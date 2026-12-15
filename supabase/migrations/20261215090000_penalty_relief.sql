-- Penalty relief rules
--
-- 1) Payment-day relief: on any day a client pays (any amount) on a loan that is in
--    penalty, that day's penalty is not charged and half the daily penalty rate is
--    taken off the penalty already added (KES 10 at the default rate of 20).
-- 2) Accounting error: when a payment is posted (or a loan re-checked) and the
--    payments show the loan was already fully repaid on an earlier date, the
--    penalties charged after that date are removed.
--
-- Every change is recorded in penalty_adjustments, linked to the payment, so a
-- payment reversal can put it back.

CREATE TABLE IF NOT EXISTS public.penalty_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  adjust_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('payment_day', 'cleared_error')),
  -- Taken off the penalty (0 when the day was only marked as not chargeable)
  amount numeric NOT NULL DEFAULT 0 CHECK (amount >= 0),
  -- Part of `amount` that had already been paid as penalty, credited to interest/principal
  credited numeric NOT NULL DEFAULT 0 CHECK (credited >= 0),
  -- For payment days: the half-rate taken off on top of the day's skipped charge
  half_off numeric NOT NULL DEFAULT 0 CHECK (half_off >= 0),
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  note text,
  undone_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS penalty_adjustments_loan_idx ON public.penalty_adjustments(loan_id, adjust_date);
CREATE UNIQUE INDEX IF NOT EXISTS penalty_adjustments_one_relief_per_day
  ON public.penalty_adjustments(loan_id, adjust_date) WHERE kind = 'payment_day' AND undone_at IS NULL;

ALTER TABLE public.penalty_adjustments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff can view penalty adjustments" ON public.penalty_adjustments;
CREATE POLICY "Staff can view penalty adjustments" ON public.penalty_adjustments
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'back_office')
         OR public.has_role(auth.uid(), 'field_officer'));

-- Daily rate and cap from Settings → Fees (defaults 20 / 75%).
CREATE OR REPLACE FUNCTION public.penalty_settings(OUT rate numeric, OUT cap_ratio numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(NULLIF((value->>'penaltyRate'), '')::numeric, 20),
         COALESCE(NULLIF((value->>'penaltyCap'), '')::numeric, 75) / 100
  FROM (SELECT (SELECT value FROM public.app_settings WHERE key = 'fees') AS value) s;
$$;

-- Payments relief rules apply from this date; earlier payment days are left as they were.
CREATE OR REPLACE FUNCTION public.penalty_relief_start() RETURNS date
LANGUAGE sql IMMUTABLE AS $$ SELECT DATE '2026-12-15' $$;

-- Take `_amount` off a loan's penalty. Whatever of it was already paid as penalty is
-- credited to interest, then principal. Returns the part credited.
CREATE OR REPLACE FUNCTION public.reduce_loan_penalty(_loan_id uuid, _amount numeric, _close boolean DEFAULT true)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  l public.loans%ROWTYPE; v_pen numeric; v_rest numeric; v_int numeric; v_prin numeric;
BEGIN
  IF COALESCE(_amount, 0) <= 0 THEN RETURN 0; END IF;
  SELECT * INTO l FROM public.loans WHERE id = _loan_id FOR UPDATE;
  v_pen := LEAST(_amount, COALESCE(l.outstanding_penalty, 0));
  v_rest := _amount - v_pen;
  v_int := LEAST(v_rest, COALESCE(l.outstanding_interest, 0)); v_rest := v_rest - v_int;
  v_prin := LEAST(v_rest, COALESCE(l.outstanding_principal, 0)); v_rest := v_rest - v_prin;
  -- penalty_since_restructure is guarded; this is an allowed system change.
  PERFORM set_config('app.restructuring', 'on', true);
  UPDATE public.loans SET
    outstanding_penalty = COALESCE(outstanding_penalty, 0) - v_pen,
    outstanding_interest = COALESCE(outstanding_interest, 0) - v_int,
    outstanding_principal = COALESCE(outstanding_principal, 0) - v_prin,
    total_due = GREATEST(0, COALESCE(total_due, 0) - (_amount - v_rest)),
    penalty_since_restructure = GREATEST(0, COALESCE(penalty_since_restructure, 0) - v_pen),
    status = CASE
      WHEN _close AND status IN ('active', 'overdue')
       AND COALESCE(outstanding_penalty, 0) - v_pen + COALESCE(outstanding_interest, 0) - v_int
           + COALESCE(outstanding_principal, 0) - v_prin <= 0.009 THEN 'closed'
      ELSE status END,
    updated_at = now()
  WHERE id = _loan_id;
  PERFORM set_config('app.restructuring', 'off', true);
  RETURN v_int + v_prin;
END; $$;

-- Base (principal + interest) repaid on a loan up to and including a day, from posted,
-- un-reversed payments, plus an optional payment not yet recorded.
CREATE OR REPLACE FUNCTION public.loan_base_paid_through(_loan_id uuid, _day date, _extra numeric DEFAULT 0)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(SUM(
           CASE WHEN t.allocation ? 'principal'
                THEN COALESCE((t.allocation->>'principal')::numeric, 0) + COALESCE((t.allocation->>'interest')::numeric, 0)
                ELSE GREATEST(0, COALESCE(t.credit, 0) - COALESCE(t.fee_amount, 0)) END), 0) + COALESCE(_extra, 0)
  FROM public.transactions t
  WHERE t.loan_id = _loan_id AND t.credit > 0 AND t.match_status = 'posted'
    AND t.reversal_of IS NULL AND t.reversed_at IS NULL
    AND (t.transaction_date AT TIME ZONE 'Africa/Nairobi')::date <= _day;
$$;

-- Penalty that should stand on a loan if it was fully repaid on `_cleared_on`:
-- daily penalties from the day after the due date up to the day before it was cleared
-- (skipping payment days), capped, less the half-rate relief given on payment days.
-- Only for loans without a restructured plan.
CREATE OR REPLACE FUNCTION public.loan_penalty_if_cleared(_loan_id uuid, _cleared_on date)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.loans%ROWTYPE; s record; v_due date; v_days int; v_half numeric;
BEGIN
  SELECT * INTO l FROM public.loans WHERE id = _loan_id;
  SELECT * INTO s FROM public.penalty_settings();
  v_due := (l.due_date AT TIME ZONE 'UTC')::date;
  IF v_due IS NULL OR _cleared_on <= v_due + 1 THEN RETURN 0; END IF;
  SELECT count(*) INTO v_days FROM generate_series(v_due + 1, _cleared_on - 1, interval '1 day') g(d)
   WHERE NOT EXISTS (SELECT 1 FROM public.penalty_adjustments a WHERE a.loan_id = _loan_id
                      AND a.kind = 'payment_day' AND a.undone_at IS NULL AND a.adjust_date = g.d::date);
  SELECT COALESCE(SUM(half_off), 0) INTO v_half FROM public.penalty_adjustments a
   WHERE a.loan_id = _loan_id AND a.kind = 'payment_day' AND a.undone_at IS NULL AND a.adjust_date < _cleared_on;
  RETURN GREATEST(0, LEAST(v_days * s.rate, COALESCE(l.interest_amount, 0) * s.cap_ratio) - v_half);
END; $$;

-- Penalty charged on a loan so far, net of payment-day and error removals:
-- what is still owed plus what payments already covered.
CREATE OR REPLACE FUNCTION public.loan_penalty_charged(_loan_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT outstanding_penalty FROM public.loans WHERE id = _loan_id), 0)
       + COALESCE((SELECT SUM(COALESCE((t.allocation->>'penalty')::numeric, 0)) FROM public.transactions t
                    WHERE t.loan_id = _loan_id AND t.credit > 0 AND t.match_status = 'posted'
                      AND t.reversal_of IS NULL AND t.reversed_at IS NULL), 0)
       - COALESCE((SELECT SUM(credited) FROM public.penalty_adjustments a
                    WHERE a.loan_id = _loan_id AND a.undone_at IS NULL), 0);
$$;

-- Cash put toward a loan (penalty + interest + principal) up to and including a day.
CREATE OR REPLACE FUNCTION public.loan_cash_paid_through(_loan_id uuid, _day date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(SUM(
           CASE WHEN t.allocation ? 'principal'
                THEN COALESCE((t.allocation->>'principal')::numeric, 0) + COALESCE((t.allocation->>'interest')::numeric, 0)
                     + COALESCE((t.allocation->>'penalty')::numeric, 0)
                ELSE GREATEST(0, COALESCE(t.credit, 0) - COALESCE(t.fee_amount, 0)) END), 0)
  FROM public.transactions t
  WHERE t.loan_id = _loan_id AND t.credit > 0 AND t.match_status = 'posted'
    AND t.reversal_of IS NULL AND t.reversed_at IS NULL
    AND (t.transaction_date AT TIME ZONE 'Africa/Nairobi')::date <= _day;
$$;

-- Accounting-error check: if the payments (plus `_extra` paid on `_extra_day`) show the
-- loan was fully repaid on an earlier day, remove penalties charged after that day.
-- Loans with a restructured plan are left alone. Returns the amount removed.
CREATE OR REPLACE FUNCTION public.remove_penalties_after_clearance(
  _loan_id uuid, _extra numeric DEFAULT 0, _extra_day date DEFAULT NULL, _tx_id uuid DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  l public.loans%ROWTYPE; v_base numeric; v_day date; v_cleared date; v_correct numeric;
  v_net numeric; v_remove numeric; v_credited numeric; v_paid numeric;
BEGIN
  SELECT * INTO l FROM public.loans WHERE id = _loan_id FOR UPDATE;
  IF NOT FOUND OR l.due_date IS NULL OR l.status NOT IN ('active', 'overdue') THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.loan_installments i WHERE i.loan_id = _loan_id) OR COALESCE(l.restructured, false) THEN
    RETURN 0;
  END IF;
  v_base := COALESCE(l.principal, 0) + COALESCE(l.interest_amount, 0);
  IF v_base <= 0 THEN RETURN 0; END IF;

  -- Earliest payment day by which the cash paid covered the loan plus the penalty
  -- that was rightly due by then.
  FOR v_day IN
    SELECT DISTINCT d FROM (
      SELECT (t.transaction_date AT TIME ZONE 'Africa/Nairobi')::date AS d FROM public.transactions t
       WHERE t.loan_id = _loan_id AND t.credit > 0 AND t.match_status = 'posted'
         AND t.reversal_of IS NULL AND t.reversed_at IS NULL
      UNION SELECT _extra_day WHERE _extra_day IS NOT NULL
    ) x WHERE d IS NOT NULL ORDER BY d
  LOOP
    v_paid := public.loan_cash_paid_through(_loan_id, v_day);
    IF _extra_day IS NOT NULL AND v_day >= _extra_day THEN v_paid := v_paid + COALESCE(_extra, 0); END IF;
    IF v_paid + 0.5 >= v_base + public.loan_penalty_if_cleared(_loan_id, v_day) THEN
      v_cleared := v_day; EXIT;
    END IF;
  END LOOP;
  IF v_cleared IS NULL THEN RETURN 0; END IF;

  v_correct := public.loan_penalty_if_cleared(_loan_id, v_cleared);
  v_net := public.loan_penalty_charged(_loan_id);
  v_remove := round(v_net - v_correct, 2);
  IF v_remove < 1 THEN RETURN 0; END IF;

  -- When a payment is about to be posted, leave closing the loan to the posting itself.
  v_credited := public.reduce_loan_penalty(_loan_id, v_remove, _extra_day IS NULL);
  INSERT INTO public.penalty_adjustments(loan_id, adjust_date, kind, amount, credited, transaction_id, note, created_by)
  VALUES (_loan_id, v_cleared, 'cleared_error', v_remove, v_credited, _tx_id,
          'Payments show the loan was fully repaid on ' || to_char(v_cleared, 'DD Mon YYYY')
          || '; penalties charged after that removed', auth.uid());
  RETURN v_remove;
END; $$;

-- Payment-day relief for a payment of `_amount` made at `_paid_at`, applied before the
-- payment is split across the loan. Also runs the accounting-error check.
CREATE OR REPLACE FUNCTION public.penalty_relief_for_payment(
  _loan_id uuid, _paid_at timestamptz, _amount numeric, _tx_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  l public.loans%ROWTYPE; s record; v_day date; v_due date; v_has_plan boolean;
  v_cleared numeric := 0; v_skip numeric := 0; v_half numeric := 0; v_in_penalty boolean;
BEGIN
  IF NOT public.can_modify_transactions(auth.uid()) THEN
    RAISE EXCEPTION 'Only admin or back office can post payments';
  END IF;
  SELECT * INTO l FROM public.loans WHERE id = _loan_id FOR UPDATE;
  IF NOT FOUND OR l.status NOT IN ('active', 'overdue') OR COALESCE(_amount, 0) <= 0 THEN
    RETURN jsonb_build_object('cleared_error', 0, 'payment_day', 0);
  END IF;
  SELECT * INTO s FROM public.penalty_settings();
  v_day := (COALESCE(_paid_at, now()) AT TIME ZONE 'Africa/Nairobi')::date;
  v_due := (l.due_date AT TIME ZONE 'UTC')::date;
  v_has_plan := EXISTS (SELECT 1 FROM public.loan_installments i WHERE i.loan_id = _loan_id);

  -- 1) Accounting error: this payment shows the loan was already cleared.
  v_cleared := public.remove_penalties_after_clearance(_loan_id, _amount, v_day, _tx_id);
  IF v_cleared > 0 THEN
    RETURN jsonb_build_object('cleared_error', v_cleared, 'payment_day', 0);
  END IF;

  -- 2) Payment-day relief (from the start date of this rule).
  IF v_day < public.penalty_relief_start() THEN
    RETURN jsonb_build_object('cleared_error', 0, 'payment_day', 0);
  END IF;
  SELECT * INTO l FROM public.loans WHERE id = _loan_id;
  v_in_penalty := COALESCE(l.outstanding_penalty, 0) > 0
                  OR (l.status = 'overdue' AND (v_has_plan OR (v_due IS NOT NULL AND v_day > v_due)));
  IF NOT v_in_penalty OR EXISTS (
       SELECT 1 FROM public.penalty_adjustments a WHERE a.loan_id = _loan_id AND a.kind = 'payment_day'
          AND a.undone_at IS NULL AND a.adjust_date = v_day) THEN
    RETURN jsonb_build_object('cleared_error', 0, 'payment_day', 0);
  END IF;

  -- Today's charge already added by the daily run? Take it back.
  IF l.last_penalty_date IS NOT NULL AND l.last_penalty_date >= v_day
     AND (v_has_plan OR (v_due IS NOT NULL AND v_day > v_due)) THEN
    v_skip := LEAST(s.rate, COALESCE(l.outstanding_penalty, 0));
  END IF;
  v_half := LEAST(s.rate / 2, GREATEST(0, COALESCE(l.outstanding_penalty, 0) - v_skip));
  PERFORM public.reduce_loan_penalty(_loan_id, v_skip + v_half, false);
  -- Recorded even when nothing was taken off, so the daily run skips this day.
  INSERT INTO public.penalty_adjustments(loan_id, adjust_date, kind, amount, half_off, transaction_id, note, created_by)
  VALUES (_loan_id, v_day, 'payment_day', v_skip + v_half, v_half, _tx_id,
          'Paid on this day: no penalty for the day, half the daily rate taken off', auth.uid());
  RETURN jsonb_build_object('cleared_error', 0, 'payment_day', v_skip + v_half);
END; $$;

-- Admin / back office: re-check a loan for penalties charged after it was repaid.
CREATE OR REPLACE FUNCTION public.recheck_loan_penalties(_loan_id uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.can_modify_transactions(auth.uid()) THEN
    RAISE EXCEPTION 'Only admin or back office can re-check penalties';
  END IF;
  RETURN public.remove_penalties_after_clearance(_loan_id);
END; $$;

-- Undo the penalty changes a payment caused (used when the payment is reversed).
CREATE OR REPLACE FUNCTION public.undo_penalty_adjustments(_tx_id uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a record; v_total numeric := 0;
BEGIN
  FOR a IN SELECT * FROM public.penalty_adjustments
            WHERE transaction_id = _tx_id AND undone_at IS NULL FOR UPDATE LOOP
    UPDATE public.loans SET
      outstanding_penalty = COALESCE(outstanding_penalty, 0) + (a.amount - a.credited),
      outstanding_principal = COALESCE(outstanding_principal, 0) + a.credited,
      total_due = COALESCE(total_due, 0) + a.amount,
      status = CASE WHEN status = 'closed' AND a.amount > 0
                    THEN CASE WHEN due_date < now() THEN 'overdue' ELSE 'active' END
                    ELSE status END,
      updated_at = now()
    WHERE id = a.loan_id;
    UPDATE public.penalty_adjustments SET undone_at = now() WHERE id = a.id;
    v_total := v_total + a.amount;
  END LOOP;
  RETURN v_total;
END; $$;

REVOKE ALL ON FUNCTION public.reduce_loan_penalty(uuid, numeric, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_penalties_after_clearance(uuid, numeric, date, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.undo_penalty_adjustments(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.penalty_relief_for_payment(uuid, timestamptz, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.penalty_relief_for_payment(uuid, timestamptz, numeric, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.recheck_loan_penalties(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recheck_loan_penalties(uuid) TO authenticated;

-- Daily run: rate and cap from Settings, and days the client paid on are skipped.
CREATE OR REPLACE FUNCTION public.apply_overdue_penalties()
 RETURNS TABLE(loan_id uuid, days_charged integer, penalty_added numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r RECORD;
  charge_from date;
  days_to_charge int;
  penalty_per_day numeric;
  cap_ratio numeric;
  raw_penalty numeric;
  max_penalty numeric;
  remaining_cap numeric;
  added numeric;
  v_missed date;
BEGIN
  SELECT s.rate, s.cap_ratio INTO penalty_per_day, cap_ratio FROM public.penalty_settings() s;
  FOR r IN
    SELECT l.id, l.due_date, l.last_penalty_date, l.interest_amount,
           l.outstanding_principal, l.outstanding_interest, l.outstanding_penalty, l.status,
           EXISTS (SELECT 1 FROM public.loan_installments i WHERE i.loan_id = l.id) AS has_plan
    FROM public.loans l
    WHERE l.status IN ('active','overdue')
      AND l.due_date IS NOT NULL
      AND (COALESCE(l.outstanding_principal,0) + COALESCE(l.outstanding_interest,0)) > 0
      -- Penalties pause while a restructure is waiting for approval. If it is rejected,
      -- the next run charges the paused days because last_penalty_date did not move.
      AND NOT EXISTS (SELECT 1 FROM public.loan_restructures x WHERE x.loan_id = l.id AND x.status = 'pending')
  LOOP
    IF r.has_plan THEN
      -- Oldest installment not fully covered by payments, if its date has passed.
      SELECT s.due_date INTO v_missed FROM public.loan_installment_schedule(r.id) s
        WHERE s.status = 'missed' ORDER BY s.seq LIMIT 1;
      IF v_missed IS NULL THEN
        UPDATE public.loans SET status = 'active', updated_at = now()
         WHERE id = r.id AND status = 'overdue';
        CONTINUE;
      END IF;
      charge_from := GREATEST(COALESCE(r.last_penalty_date, v_missed), v_missed);
    ELSE
      IF (r.due_date AT TIME ZONE 'UTC')::date >= CURRENT_DATE THEN CONTINUE; END IF;
      charge_from := GREATEST(
        COALESCE(r.last_penalty_date, (r.due_date AT TIME ZONE 'UTC')::date),
        (r.due_date AT TIME ZONE 'UTC')::date
      );
    END IF;

    max_penalty := COALESCE(r.interest_amount, 0) * cap_ratio;
    remaining_cap := max_penalty - COALESCE(r.outstanding_penalty, 0);
    -- Days a client paid on are not charged (payment-day relief).
    days_to_charge := (CURRENT_DATE - charge_from) - (
      SELECT count(*) FROM public.penalty_adjustments a
       WHERE a.loan_id = r.id AND a.kind = 'payment_day' AND a.undone_at IS NULL
         AND a.adjust_date > charge_from AND a.adjust_date <= CURRENT_DATE)::int;

    IF days_to_charge > 0 AND remaining_cap > 0 THEN
      raw_penalty := days_to_charge * penalty_per_day;
      added := LEAST(raw_penalty, remaining_cap);

      UPDATE public.loans
      SET outstanding_penalty = COALESCE(outstanding_penalty,0) + added,
          total_due = COALESCE(total_due,0) + added,
          penalty_since_restructure = CASE WHEN restructured THEN penalty_since_restructure + added
                                           ELSE penalty_since_restructure END,
          status = 'overdue',
          last_penalty_date = CURRENT_DATE,
          updated_at = now()
      WHERE id = r.id;

      loan_id := r.id;
      days_charged := days_to_charge;
      penalty_added := added;
      RETURN NEXT;
    ELSE
      UPDATE public.loans
      SET status = 'overdue', updated_at = now()
      WHERE id = r.id AND status <> 'overdue';
    END IF;
  END LOOP;
END;
$function$;

-- Payments go through the relief rules before they are split across the loan.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'post_existing_payment_core') THEN
    ALTER FUNCTION public.post_existing_payment(uuid, uuid, uuid) RENAME TO post_existing_payment_core;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'record_manual_payment_core') THEN
    ALTER FUNCTION public.record_manual_payment(uuid, numeric, timestamptz, text, text, jsonb) RENAME TO record_manual_payment_core;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'reverse_payment_core') THEN
    ALTER FUNCTION public.reverse_payment(uuid, text) RENAME TO reverse_payment_core;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.post_existing_payment(_transaction_id uuid, _client_id uuid, _loan_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v_tx public.transactions%ROWTYPE; v_relief jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_tx FROM public.transactions WHERE id = _transaction_id;
  IF FOUND AND v_tx.match_status NOT IN ('posted', 'rejected') AND COALESCE(v_tx.credit, 0) > 0
     AND EXISTS (SELECT 1 FROM public.loans WHERE id = _loan_id AND client_id = _client_id) THEN
    v_relief := public.penalty_relief_for_payment(_loan_id, v_tx.transaction_date, v_tx.credit, _transaction_id);
  END IF;
  v_res := public.post_existing_payment_core(_transaction_id, _client_id, _loan_id);
  RETURN v_res || jsonb_build_object('penalty_relief', COALESCE(v_relief, '{}'::jsonb));
END; $$;

-- Attach the relief given in this database transaction to the payment just recorded.
CREATE OR REPLACE FUNCTION public.link_penalty_adjustments(_loan_id uuid, _tx_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.penalty_adjustments SET transaction_id = _tx_id
   WHERE loan_id = _loan_id AND transaction_id IS NULL AND created_at = now()
     AND EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = _tx_id AND t.loan_id = _loan_id);
$$;
REVOKE ALL ON FUNCTION public.link_penalty_adjustments(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_penalty_adjustments(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_manual_payment(
  _loan_id uuid, _amount numeric, _transaction_date timestamptz, _description text,
  _provider_transaction_id text DEFAULT NULL, _provider_payload jsonb DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v_id uuid;
BEGIN
  IF COALESCE(_amount, 0) > 0 AND _transaction_date <= now() THEN
    PERFORM public.penalty_relief_for_payment(_loan_id, _transaction_date, _amount, NULL);
  END IF;
  v_id := public.record_manual_payment_core(_loan_id, _amount, _transaction_date, _description,
                                            _provider_transaction_id, _provider_payload);
  PERFORM public.link_penalty_adjustments(_loan_id, v_id);
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.reverse_payment(_transaction_id uuid, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_res jsonb; v_undone numeric;
BEGIN
  v_res := public.reverse_payment_core(_transaction_id, _reason);
  v_undone := public.undo_penalty_adjustments(_transaction_id);
  RETURN v_res || jsonb_build_object('penalty_relief_undone', v_undone);
END; $$;

REVOKE ALL ON FUNCTION public.post_existing_payment(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_existing_payment(uuid, uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.record_manual_payment(uuid, numeric, timestamptz, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_manual_payment(uuid, numeric, timestamptz, text, text, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.reverse_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_payment(uuid, text) TO authenticated;
-- The core versions are only reached through the wrappers above.
REVOKE ALL ON FUNCTION public.reverse_payment_core(uuid, text) FROM PUBLIC, anon, authenticated;
