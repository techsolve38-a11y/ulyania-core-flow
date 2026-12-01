-- Installment-based loan limit algorithm.
--
-- Each weekly installment (total of principal + interest / weeks, due every 7 days
-- from disbursement) is scored by the day it became fully paid:
--   paid >= earlyDays (2) days before due  -> +earlyBonus   (2,000)
--   paid 0-1 days before due               -> +onTimeBonus  (1,000)
--   paid within lateGraceDays (1) after due -> counts as on time
--   later than that, or unpaid past due    -> -latePenalty (0: earns nothing; settable)
-- An installment counts as paid once paid-to-date is within shortfallTolerance (KES)
-- of the amount due by then.
--   not yet due and unpaid                 -> not scored
-- A loan's increase is capped at perLoanCap (4,000); decreases are not capped.
-- Restructured loans count -restructurePenalty (2,000) instead.
-- Increases only apply once the client has repaid unlockAfterLoans (3) loans;
-- decreases always apply. Result is kept within minLimit..maxLimit.

UPDATE public.app_settings
SET value = jsonb_build_object(
  'startingLimit', COALESCE((value->>'startingLimit')::numeric, 10000),
  'earlyBonus', 2000,
  'onTimeBonus', 1000,
  'latePenalty', 0,
  'earlyDays', 2,
  'lateGraceDays', 1,
  'neutralLateDays', 7,
  'shortfallTolerance', 100,
  'perLoanCap', 4000,
  'unlockAfterLoans', 3,
  'restructurePenalty', 2000,
  'minLimit', COALESCE((value->>'minLimit')::numeric, 5000),
  'maxLimit', COALESCE((value->>'maxLimit')::numeric, 50000)
)
WHERE key = 'loan_limits';

-- Per-loan scoring, oldest loan first.
CREATE OR REPLACE FUNCTION public.client_limit_breakdown(_client_id uuid)
RETURNS TABLE (
  loan_id uuid, disbursed_at timestamptz, principal numeric, status text, restructured boolean,
  installments int, early int, on_time int, late int, not_due int, raw_change numeric, change numeric
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  s jsonb;
  v_early numeric; v_ontime numeric; v_late numeric; v_early_days int; v_cap numeric; v_restr numeric;
  v_grace int; v_tol numeric; v_neutral int;
  l record;
  n int; inst numeric; i int; due date; paid_on date; d int;
  v_dates date[]; v_cums numeric[]; k int; v_last date;
  v_today date := (now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
  SELECT value INTO s FROM public.app_settings WHERE key = 'loan_limits';
  v_early      := COALESCE((s->>'earlyBonus')::numeric, 2000);
  v_ontime     := COALESCE((s->>'onTimeBonus')::numeric, 1000);
  v_late       := COALESCE((s->>'latePenalty')::numeric, 1000);
  v_early_days := COALESCE((s->>'earlyDays')::int, 2);
  v_cap        := COALESCE((s->>'perLoanCap')::numeric, 4000);
  v_restr      := COALESCE((s->>'restructurePenalty')::numeric, 2000);
  v_grace      := COALESCE((s->>'lateGraceDays')::int, 0);
  v_tol        := COALESCE((s->>'shortfallTolerance')::numeric, 0);
  v_neutral    := COALESCE((s->>'neutralLateDays')::int, 0);

  FOR l IN
    SELECT lo.id, lo.disbursed_at, lo.principal, lo.interest_amount, lo.status, lo.due_date,
           lo.restructure_count > 0 AS restr, lo.updated_at,
           COALESCE(a.duration_weeks,
                    GREATEST(1, round(extract(epoch FROM (lo.due_date - lo.disbursed_at)) / 604800)::int)) AS weeks
    FROM public.loans lo
    LEFT JOIN public.loan_applications a ON a.disbursed_loan_id = lo.id
    WHERE lo.client_id = _client_id AND lo.status <> 'reversed' AND lo.disbursed_at IS NOT NULL
    ORDER BY lo.disbursed_at
  LOOP
    loan_id := l.id; disbursed_at := l.disbursed_at; principal := l.principal; status := l.status;
    restructured := l.restr;
    early := 0; on_time := 0; late := 0; not_due := 0;

    IF l.restr THEN
      installments := 0; raw_change := -v_restr; change := -v_restr;
      RETURN NEXT; CONTINUE;
    END IF;

    -- Payments towards principal + interest, in date order, with running totals.
    SELECT array_agg(x.paid_day ORDER BY x.td, x.id), array_agg(x.cum ORDER BY x.td, x.id)
      INTO v_dates, v_cums
    FROM (
      SELECT t.id, t.transaction_date AS td,
             -- Payments entered from pasted SMS hold Kenyan clock time labelled as UTC.
             (CASE WHEN t.payment_provider = 'manual_sms' THEN t.transaction_date AT TIME ZONE 'UTC'
                   ELSE t.transaction_date AT TIME ZONE 'Africa/Nairobi' END)::date AS paid_day,
             SUM(COALESCE((t.allocation->>'principal')::numeric + (t.allocation->>'interest')::numeric, t.credit))
               OVER (ORDER BY t.transaction_date, t.id) AS cum
      FROM public.transactions t
      WHERE t.loan_id = l.id AND t.match_status = 'posted' AND COALESCE(t.credit, 0) > 0
        AND t.reversal_of IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.transactions r WHERE r.reversal_of = t.id)
    ) x;
    v_last := CASE WHEN v_dates IS NULL THEN (l.updated_at AT TIME ZONE 'Africa/Nairobi')::date
                   ELSE v_dates[array_length(v_dates, 1)] END;

    n := GREATEST(1, l.weeks);
    installments := n;
    inst := (COALESCE(l.principal, 0) + COALESCE(l.interest_amount, 0)) / n;

    FOR i IN 1..n LOOP
      due := (l.disbursed_at AT TIME ZONE 'Africa/Nairobi')::date + 7 * i;
      paid_on := NULL;
      IF v_dates IS NOT NULL THEN
        FOR k IN 1..array_length(v_dates, 1) LOOP
          -- Covered once paid-to-date reaches this installment, less the allowed shortfall.
          IF v_cums[k] >= inst * i - GREATEST(1, v_tol) THEN paid_on := v_dates[k]; EXIT; END IF;
        END LOOP;
      END IF;
      -- Closed loans settled without a matching payment (credit, waiver): use the closing date.
      IF paid_on IS NULL AND l.status = 'closed' THEN paid_on := v_last; END IF;

      IF paid_on IS NULL THEN
        IF due < v_today - v_neutral THEN late := late + 1; ELSE not_due := not_due + 1; END IF;
      ELSE
        d := due - paid_on;
        IF d >= v_early_days THEN early := early + 1;
        ELSIF d >= -v_grace THEN on_time := on_time + 1;
        ELSIF d >= -v_neutral THEN NULL; -- a little late: earns nothing, costs nothing
        ELSE late := late + 1;
        END IF;
      END IF;
    END LOOP;

    raw_change := early * v_early + on_time * v_ontime - late * v_late;
    change := LEAST(v_cap, raw_change);
    RETURN NEXT;
  END LOOP;
END; $$;

CREATE OR REPLACE FUNCTION public.client_loan_limit(_client_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  s jsonb;
  v_start numeric; v_min numeric; v_max numeric; v_unlock int;
  v_repaid int; v_unlocked boolean;
  v_up numeric; v_down numeric; v_auto numeric;
  v_early int; v_ontime int; v_late int; v_restr int;
  v_loans jsonb;
  c public.clients%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT * INTO c FROM public.clients WHERE id = _client_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT value INTO s FROM public.app_settings WHERE key = 'loan_limits';
  v_start  := COALESCE((s->>'startingLimit')::numeric, 10000);
  v_min    := COALESCE((s->>'minLimit')::numeric, 5000);
  v_max    := COALESCE((s->>'maxLimit')::numeric, 50000);
  v_unlock := COALESCE((s->>'unlockAfterLoans')::int, 3);

  SELECT count(*) INTO v_repaid FROM public.loans
   WHERE client_id = _client_id AND status = 'closed';
  v_unlocked := v_repaid >= v_unlock;

  SELECT COALESCE(SUM(GREATEST(b.change, 0)), 0), COALESCE(SUM(LEAST(b.change, 0)), 0),
         COALESCE(SUM(b.early), 0), COALESCE(SUM(b.on_time), 0), COALESCE(SUM(b.late), 0),
         COUNT(*) FILTER (WHERE b.restructured),
         COALESCE(jsonb_agg(jsonb_build_object(
           'loan_id', b.loan_id, 'disbursed_at', b.disbursed_at, 'principal', b.principal, 'status', b.status,
           'restructured', b.restructured, 'installments', b.installments, 'early', b.early,
           'on_time', b.on_time, 'late', b.late, 'not_due', b.not_due,
           'raw_change', b.raw_change, 'change', b.change) ORDER BY b.disbursed_at), '[]'::jsonb)
    INTO v_up, v_down, v_early, v_ontime, v_late, v_restr, v_loans
  FROM public.client_limit_breakdown(_client_id) b;

  v_auto := LEAST(v_max, GREATEST(v_min, v_start + CASE WHEN v_unlocked THEN v_up ELSE 0 END + v_down));

  RETURN jsonb_build_object(
    'limit', COALESCE(c.loan_limit_override, v_auto),
    'auto_limit', v_auto,
    'override', c.loan_limit_override,
    'override_reason', c.loan_limit_override_reason,
    'override_at', c.loan_limit_override_at,
    'repaid_loans', v_repaid,
    'unlocked', v_unlocked,
    'earned', v_up,
    'deducted', -v_down,
    'early_installments', v_early,
    'on_time_installments', v_ontime,
    'late_installments', v_late,
    'restructured_loans', v_restr,
    'loans', v_loans,
    'rules', s
  );
END; $$;

REVOKE ALL ON FUNCTION public.client_limit_breakdown(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_limit_breakdown(uuid) TO authenticated;
