-- Track registration (new clients, once) and processing (every loan) fees per loan.
-- Fees are normally paid before payout. Overpayments go: unpaid fees on this loan ->
-- next loan's processing fee (held as fee_prepaid) -> held credit.

-- Settings: registrationFee (was newClientFee) and processingFee.
UPDATE public.app_settings
SET value = jsonb_build_object(
  'registrationFee', COALESCE((value->>'registrationFee')::numeric, (value->>'newClientFee')::numeric, 200),
  'processingFee',   COALESCE((value->>'processingFee')::numeric, 500),
  'penaltyRate',     COALESCE((value->>'penaltyRate')::numeric, 20),
  'penaltyCap',      COALESCE((value->>'penaltyCap')::numeric, 75)
)
WHERE key = 'fees';

CREATE TABLE IF NOT EXISTS public.loan_fees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id),
  kind text NOT NULL CHECK (kind IN ('registration', 'processing')),
  amount_due numeric NOT NULL CHECK (amount_due >= 0),
  amount_paid numeric NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  -- how it was paid: before_payout | deducted_at_payout | prepaid (earlier overpayment)
  -- | overpayment | assumed_before_payout (loans from before fees were tracked) | waived
  paid_via text,
  source_transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE (loan_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_loan_fees_client ON public.loan_fees (client_id);

ALTER TABLE public.loan_fees ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.loan_fees TO authenticated;
GRANT ALL ON public.loan_fees TO service_role;
DROP POLICY IF EXISTS "Staff view fees of visible loans" ON public.loan_fees;
CREATE POLICY "Staff view fees of visible loans" ON public.loan_fees FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.loans l WHERE l.id = loan_fees.loan_id));
DROP POLICY IF EXISTS "Admin and back office record fees" ON public.loan_fees;
CREATE POLICY "Admin and back office record fees" ON public.loan_fees FOR INSERT TO authenticated
  WITH CHECK (public.can_modify_transactions(auth.uid()));
DROP POLICY IF EXISTS "Admin and back office update fees" ON public.loan_fees;
CREATE POLICY "Admin and back office update fees" ON public.loan_fees FOR UPDATE TO authenticated
  USING (public.can_modify_transactions(auth.uid())) WITH CHECK (public.can_modify_transactions(auth.uid()));

-- Fees owed for a loan: processing on every loan, registration on the client's first loan.
CREATE OR REPLACE FUNCTION public.ensure_loan_fees(_loan_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path TO 'public'
AS $$
DECLARE l public.loans%ROWTYPE; s jsonb; v_first boolean;
BEGIN
  SELECT * INTO l FROM public.loans WHERE id = _loan_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT value INTO s FROM public.app_settings WHERE key = 'fees';
  SELECT NOT EXISTS (
    SELECT 1 FROM public.loans x WHERE x.client_id = l.client_id AND x.id <> l.id AND x.status <> 'reversed'
      AND (x.disbursed_at < l.disbursed_at OR (x.disbursed_at = l.disbursed_at AND x.id < l.id))
  ) INTO v_first;
  INSERT INTO public.loan_fees (loan_id, client_id, kind, amount_due, created_by)
  VALUES (l.id, l.client_id, 'processing', COALESCE(l.processing_fee, (s->>'processingFee')::numeric, 500), auth.uid())
  ON CONFLICT (loan_id, kind) DO NOTHING;
  IF v_first THEN
    INSERT INTO public.loan_fees (loan_id, client_id, kind, amount_due, created_by)
    VALUES (l.id, l.client_id, 'registration', COALESCE((s->>'registrationFee')::numeric, 200), auth.uid())
    ON CONFLICT (loan_id, kind) DO NOTHING;
  END IF;
END; $$;

-- Pay this loan's unpaid fees from an amount; returns how much was used.
CREATE OR REPLACE FUNCTION public.pay_loan_fees(_loan_id uuid, _amount numeric, _via text, _tx_id uuid DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SET search_path TO 'public'
AS $$
DECLARE f record; v_left numeric := GREATEST(COALESCE(_amount, 0), 0); v_take numeric;
BEGIN
  PERFORM public.ensure_loan_fees(_loan_id);
  FOR f IN SELECT * FROM public.loan_fees WHERE loan_id = _loan_id AND amount_paid < amount_due
           ORDER BY CASE kind WHEN 'registration' THEN 0 ELSE 1 END FOR UPDATE LOOP
    EXIT WHEN v_left <= 0.009;
    v_take := LEAST(v_left, f.amount_due - f.amount_paid);
    UPDATE public.loan_fees SET amount_paid = amount_paid + v_take,
      paid_via = CASE WHEN paid_via IS NULL OR paid_via = _via THEN _via ELSE paid_via || '+' || _via END,
      source_transaction_id = COALESCE(_tx_id, source_transaction_id), paid_at = now()
    WHERE id = f.id;
    v_left := v_left - v_take;
  END LOOP;
  RETURN GREATEST(COALESCE(_amount, 0), 0) - v_left;
END; $$;

-- Existing loans: fees were paid before payout but never recorded.
INSERT INTO public.loan_fees (loan_id, client_id, kind, amount_due, amount_paid, paid_via, paid_at)
SELECT l.id, l.client_id, 'processing', COALESCE(l.processing_fee, 500), COALESCE(l.processing_fee, 500), 'assumed_before_payout', l.disbursed_at
FROM public.loans l WHERE l.status <> 'reversed' AND l.disbursed_at IS NOT NULL
ON CONFLICT (loan_id, kind) DO NOTHING;
INSERT INTO public.loan_fees (loan_id, client_id, kind, amount_due, amount_paid, paid_via, paid_at)
SELECT l.id, l.client_id, 'registration', 200, 200, 'assumed_before_payout', l.disbursed_at
FROM public.loans l
WHERE l.status <> 'reversed' AND l.disbursed_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.loans x WHERE x.client_id = l.client_id AND x.id <> l.id AND x.status <> 'reversed'
                  AND (x.disbursed_at < l.disbursed_at OR (x.disbursed_at = l.disbursed_at AND x.id < l.id)))
ON CONFLICT (loan_id, kind) DO NOTHING;

-- Overpayment: unpaid fees on this loan -> next loan's processing fee -> credit.
CREATE OR REPLACE FUNCTION public.handle_overpayment(_client_id uuid, _loan_id uuid, _tx_id uuid, _excess numeric)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public'
AS $$
DECLARE
  v_fees jsonb; v_proc numeric; v_left numeric := _excess;
  v_this_fees numeric := 0; v_next_fee numeric := 0; v_credit numeric := 0; v_held numeric;
BEGIN
  IF _excess <= 0 THEN RETURN jsonb_build_object('fee', 0, 'credit', 0, 'loan_fees', 0, 'next_loan_fee', 0); END IF;
  SELECT value INTO v_fees FROM public.app_settings WHERE key = 'fees';
  v_proc := COALESCE((v_fees->>'processingFee')::numeric, 500);

  -- 1) fees still unpaid on this loan
  v_this_fees := public.pay_loan_fees(_loan_id, v_left, 'overpayment', _tx_id);
  v_left := v_left - v_this_fees;

  -- 2) next loan's processing fee, topping up anything already set aside
  SELECT COALESCE(SUM(amount), 0) INTO v_held FROM public.client_credits
   WHERE client_id = _client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL;
  v_next_fee := LEAST(v_left, GREATEST(0, v_proc - v_held));
  IF v_next_fee > 0 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, source_loan_id, reason, created_by)
    VALUES (_client_id, 'fee_prepaid', v_next_fee, _tx_id, _loan_id, 'Processing fee for next loan taken from overpayment', auth.uid());
  END IF;
  v_left := v_left - v_next_fee;

  -- 3) the rest is held as credit for the next loan
  v_credit := v_left;
  IF v_credit > 0 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, source_loan_id, reason, created_by)
    VALUES (_client_id, 'credit', v_credit, _tx_id, _loan_id, 'Overpayment held as credit for next loan', auth.uid());
  END IF;

  RETURN jsonb_build_object('fee', v_this_fees + v_next_fee, 'credit', v_credit,
                            'loan_fees', v_this_fees, 'next_loan_fee', v_next_fee);
END; $$;

-- Disbursement: record fees owed; use any fee set aside from an earlier overpayment;
-- the rest is marked paid before payout unless _fees_paid_before_payout is false.
DROP FUNCTION IF EXISTS public.disburse_approved_loan(uuid, timestamptz, timestamptz, text);
CREATE OR REPLACE FUNCTION public.disburse_approved_loan(
  _application_id uuid, _disbursed_at timestamptz, _due_date timestamptz,
  _override_reason text DEFAULT NULL, _fees_paid_before_payout boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_app public.loan_applications%ROWTYPE; v_loan_id uuid; v_uid uuid := auth.uid();
  v_credit numeric; v_int numeric; v_prin numeric; v_prepaid numeric; v_used numeric;
BEGIN
  IF NOT public.can_modify_transactions(v_uid) THEN RAISE EXCEPTION 'Only admin or back office can disburse loans'; END IF;
  SELECT * INTO v_app FROM public.loan_applications WHERE id = _application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan application not found'; END IF;
  IF v_app.status <> 'approved' THEN RAISE EXCEPTION 'Only approved applications can be disbursed'; END IF;
  IF v_app.disbursed_loan_id IS NOT NULL THEN RAISE EXCEPTION 'This application has already been disbursed'; END IF;
  IF _due_date <= _disbursed_at THEN RAISE EXCEPTION 'Due date must be after disbursement date'; END IF;
  INSERT INTO public.loans (
    client_id, client_code, loan_application_id, principal, interest_amount,
    processing_fee, total_due, outstanding_principal, outstanding_interest,
    outstanding_penalty, disbursed_at, due_date, status, duplicate_override_reason
  ) VALUES (
    v_app.client_id, v_app.client_code, v_app.id, v_app.principal, v_app.interest_amount,
    v_app.processing_fee, v_app.total_due, v_app.principal, v_app.interest_amount,
    0, _disbursed_at, _due_date, 'active', NULLIF(trim(_override_reason), '')
  ) RETURNING id INTO v_loan_id;
  UPDATE public.loan_applications SET status = 'active', disbursed_loan_id = v_loan_id WHERE id = v_app.id;
  INSERT INTO public.transactions (
    transaction_date, description, debit, credit, running_balance, match_status,
    match_confidence, match_reason, client_id, loan_id, created_by, posted_at, posted_by
  ) VALUES (
    _disbursed_at, 'Disbursement to ' || v_app.client_code || ' — KES ' || v_app.principal::text,
    v_app.principal, 0, 0, 'posted', 1, 'Loan disbursement', v_app.client_id, v_loan_id, v_uid, now(), v_uid
  );

  -- Fees: what's owed for this loan, paid first from any fee set aside earlier.
  PERFORM public.ensure_loan_fees(v_loan_id);
  SELECT COALESCE(SUM(amount), 0) INTO v_prepaid FROM public.client_credits
   WHERE client_id = v_app.client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL;
  v_used := public.pay_loan_fees(v_loan_id, v_prepaid, 'prepaid', NULL);
  UPDATE public.client_credits SET applied_loan_id = v_loan_id
   WHERE client_id = v_app.client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL;
  IF v_prepaid - v_used > 0.009 THEN
    -- set aside more than this loan's fees: keep the difference as credit
    INSERT INTO public.client_credits(client_id, kind, amount, source_loan_id, reason, created_by)
    VALUES (v_app.client_id, 'credit', v_prepaid - v_used, v_loan_id, 'Prepaid fee above this loan''s fees, kept as credit', v_uid);
  END IF;
  IF COALESCE(_fees_paid_before_payout, true) THEN
    PERFORM public.pay_loan_fees(v_loan_id, 1e12, 'before_payout', NULL);
  END IF;

  -- Apply held credit (interest -> principal; new loan has no penalty)
  SELECT COALESCE(SUM(amount),0) INTO v_credit FROM public.client_credits WHERE client_id = v_app.client_id AND kind = 'credit';
  IF v_credit > 0.009 THEN
    v_int := LEAST(v_credit, v_app.interest_amount);
    v_prin := LEAST(v_credit - v_int, v_app.principal);
    v_credit := v_int + v_prin;
    UPDATE public.loans SET outstanding_interest = outstanding_interest - v_int,
      outstanding_principal = outstanding_principal - v_prin WHERE id = v_loan_id;
    INSERT INTO public.client_credits(client_id, kind, amount, applied_loan_id, reason, created_by)
    VALUES (v_app.client_id, 'credit', -v_credit, v_loan_id, 'Held credit applied to new loan', v_uid);
    INSERT INTO public.transactions (
      transaction_date, description, debit, credit, running_balance, match_status, match_confidence,
      match_reason, client_id, loan_id, allocation, created_by, posted_at, posted_by, payment_provider
    ) VALUES (
      _disbursed_at, 'Held overpayment credit of KES ' || v_credit::text || ' applied', 0, 0, 0, 'posted', 1,
      'Client credit applied (no new cash)', v_app.client_id, v_loan_id,
      jsonb_build_object('penalty',0,'interest',v_int,'principal',v_prin,'client_credit_applied',v_credit),
      v_uid, now(), v_uid, 'client_credit'
    );
  END IF;
  RETURN v_loan_id;
END; $function$;

-- What a client should pay before the next payout: fees for a new loan, less anything set aside.
CREATE OR REPLACE FUNCTION public.client_fees_due_before_payout(_client_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $$
  WITH s AS (SELECT value v FROM public.app_settings WHERE key = 'fees'),
  c AS (
    SELECT NOT EXISTS (SELECT 1 FROM public.loans WHERE client_id = _client_id AND status <> 'reversed') AS is_new,
           (SELECT COALESCE(SUM(amount), 0) FROM public.client_credits
             WHERE client_id = _client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL) AS prepaid
  )
  SELECT jsonb_build_object(
    'is_new', c.is_new,
    'registration', CASE WHEN c.is_new THEN COALESCE((s.v->>'registrationFee')::numeric, 200) ELSE 0 END,
    'processing', COALESCE((s.v->>'processingFee')::numeric, 500),
    'prepaid', c.prepaid,
    'to_pay', GREATEST(0, CASE WHEN c.is_new THEN COALESCE((s.v->>'registrationFee')::numeric, 200) ELSE 0 END
                          + COALESCE((s.v->>'processingFee')::numeric, 500) - c.prepaid))
  FROM s, c;
$$;
GRANT EXECUTE ON FUNCTION public.client_fees_due_before_payout(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.disburse_approved_loan(uuid, timestamptz, timestamptz, text, boolean) TO authenticated;
