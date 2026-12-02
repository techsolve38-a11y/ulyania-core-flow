-- Read pasted-SMS payment times correctly for both old (shifted) and new (correct) rows.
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
             -- Older pasted-SMS payments hold Kenyan clock time labelled as UTC; newer ones
             -- (provider_payload.tz = 'eat') are stored correctly.
             (CASE WHEN t.payment_provider = 'manual_sms' AND COALESCE(t.provider_payload->>'tz', '') <> 'eat'
                   THEN t.transaction_date AT TIME ZONE 'UTC'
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

