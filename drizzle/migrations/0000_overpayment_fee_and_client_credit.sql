CREATE TABLE public.client_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id),
  kind text NOT NULL DEFAULT 'credit', -- 'credit' (+/-) or 'fee_prepaid'
  amount numeric NOT NULL,
  source_transaction_id uuid,
  source_loan_id uuid,
  applied_loan_id uuid,
  reason text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.client_credits TO authenticated;
GRANT ALL ON public.client_credits TO service_role;
ALTER TABLE public.client_credits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff view client credits" ON public.client_credits FOR SELECT TO authenticated
  USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'back_office'));
CREATE POLICY "Admin and back_office insert client credits" ON public.client_credits FOR INSERT TO authenticated
  WITH CHECK (can_modify_transactions(auth.uid()));
CREATE INDEX idx_client_credits_client ON public.client_credits(client_id);

CREATE OR REPLACE FUNCTION public.handle_overpayment(_client_id uuid, _loan_id uuid, _tx_id uuid, _excess numeric)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v_fee numeric; v_credit numeric; v_fees jsonb;
BEGIN
  IF _excess <= 0 THEN RETURN jsonb_build_object('fee',0,'credit',0); END IF;
  SELECT value INTO v_fees FROM public.app_settings WHERE key='fees';
  v_fee := COALESCE((v_fees->>'repeatClientFee')::numeric, 200);
  v_fee := LEAST(_excess, v_fee);
  v_credit := _excess - v_fee;
  IF v_fee > 0 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, source_loan_id, reason, created_by)
    VALUES (_client_id, 'fee_prepaid', v_fee, _tx_id, _loan_id, 'Processing fee for next loan taken from overpayment', auth.uid());
  END IF;
  IF v_credit > 0 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, source_loan_id, reason, created_by)
    VALUES (_client_id, 'credit', v_credit, _tx_id, _loan_id, 'Overpayment held as credit for next loan', auth.uid());
  END IF;
  RETURN jsonb_build_object('fee', v_fee, 'credit', v_credit);
END; $$;

CREATE OR REPLACE FUNCTION public.post_existing_payment(_transaction_id uuid, _client_id uuid, _loan_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE
  v_tx public.transactions%ROWTYPE; v_loan public.loans%ROWTYPE; v_uid uuid := auth.uid();
  v_amount numeric; v_remaining numeric; v_penalty numeric; v_interest numeric; v_principal numeric;
  v_unallocated numeric; v_remaining_balance numeric; v_over jsonb := jsonb_build_object('fee',0,'credit',0);
BEGIN
  IF NOT public.can_modify_transactions(v_uid) THEN RAISE EXCEPTION 'Only admin or back office can post payments'; END IF;
  SELECT * INTO v_tx FROM public.transactions WHERE id = _transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF v_tx.match_status = 'posted' THEN RAISE EXCEPTION 'This payment has already been posted'; END IF;
  IF v_tx.match_status = 'rejected' THEN RAISE EXCEPTION 'This payment was rejected'; END IF;
  SELECT * INTO v_loan FROM public.loans WHERE id = _loan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan not found'; END IF;
  IF v_loan.client_id <> _client_id THEN RAISE EXCEPTION 'Loan does not belong to the selected client'; END IF;
  IF v_loan.status NOT IN ('active', 'overdue') THEN RAISE EXCEPTION 'Payments can only be posted to active or overdue loans'; END IF;
  v_amount := COALESCE(v_tx.credit, 0);
  IF v_amount <= 0 THEN RAISE EXCEPTION 'Transaction has no credit amount'; END IF;
  v_remaining := v_amount;
  v_penalty := LEAST(v_remaining, COALESCE(v_loan.outstanding_penalty, 0)); v_remaining := v_remaining - v_penalty;
  v_interest := LEAST(v_remaining, COALESCE(v_loan.outstanding_interest, 0)); v_remaining := v_remaining - v_interest;
  v_principal := LEAST(v_remaining, COALESCE(v_loan.outstanding_principal, 0));
  v_unallocated := GREATEST(0, v_remaining - v_principal);
  v_remaining_balance := COALESCE(v_loan.outstanding_penalty, 0) + COALESCE(v_loan.outstanding_interest, 0) + COALESCE(v_loan.outstanding_principal, 0) - v_penalty - v_interest - v_principal;
  UPDATE public.loans SET
    outstanding_penalty = COALESCE(outstanding_penalty, 0) - v_penalty,
    outstanding_interest = COALESCE(outstanding_interest, 0) - v_interest,
    outstanding_principal = COALESCE(outstanding_principal, 0) - v_principal,
    status = CASE WHEN v_remaining_balance <= 0.009 THEN 'closed' ELSE status END,
    updated_at = now()
  WHERE id = _loan_id;
  IF v_unallocated > 0 THEN
    v_over := public.handle_overpayment(_client_id, _loan_id, _transaction_id, v_unallocated);
  END IF;
  UPDATE public.transactions SET
    client_id = _client_id, loan_id = _loan_id, match_status = 'posted',
    allocation = jsonb_build_object('penalty', v_penalty, 'interest', v_interest, 'principal', v_principal, 'unallocated', 0,
      'processing_fee', v_over->'fee', 'client_credit', v_over->'credit'),
    posted_at = now(), posted_by = v_uid, reviewed_at = now(), reviewed_by = v_uid,
    updated_by = v_uid, matched_at = now()
  WHERE id = _transaction_id;
  RETURN jsonb_build_object('penalty', v_penalty, 'interest', v_interest, 'principal', v_principal, 'unallocated', 0,
    'processing_fee', v_over->'fee', 'client_credit', v_over->'credit');
END; $function$;

CREATE OR REPLACE FUNCTION public.record_manual_payment(_loan_id uuid, _amount numeric, _transaction_date timestamp with time zone, _description text, _provider_transaction_id text DEFAULT NULL::text, _provider_payload jsonb DEFAULT NULL::jsonb)
 RETURNS uuid LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE
  v_loan public.loans%ROWTYPE; v_tx_id uuid; v_uid uuid := auth.uid();
  v_remaining numeric; v_penalty numeric; v_interest numeric; v_principal numeric;
  v_unallocated numeric; v_remaining_balance numeric; v_over jsonb := jsonb_build_object('fee',0,'credit',0);
BEGIN
  IF NOT public.can_modify_transactions(v_uid) THEN RAISE EXCEPTION 'Only admin or back office can record repayments'; END IF;
  IF _amount <= 0 THEN RAISE EXCEPTION 'Payment amount must be positive'; END IF;
  IF _transaction_date > now() THEN RAISE EXCEPTION 'Payment date cannot be in the future'; END IF;
  SELECT * INTO v_loan FROM public.loans WHERE id = _loan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan not found'; END IF;
  IF v_loan.status NOT IN ('active', 'overdue') THEN RAISE EXCEPTION 'Payments can only be posted to active or overdue loans'; END IF;
  v_remaining := _amount;
  v_penalty := LEAST(v_remaining, COALESCE(v_loan.outstanding_penalty, 0)); v_remaining := v_remaining - v_penalty;
  v_interest := LEAST(v_remaining, COALESCE(v_loan.outstanding_interest, 0)); v_remaining := v_remaining - v_interest;
  v_principal := LEAST(v_remaining, COALESCE(v_loan.outstanding_principal, 0)); v_remaining := v_remaining - v_principal;
  v_unallocated := GREATEST(0, v_remaining);
  v_remaining_balance := COALESCE(v_loan.outstanding_penalty, 0) + COALESCE(v_loan.outstanding_interest, 0) + COALESCE(v_loan.outstanding_principal, 0) - v_penalty - v_interest - v_principal;
  INSERT INTO public.transactions (
    transaction_date, description, credit, debit, running_balance, match_status,
    match_confidence, match_reason, client_id, loan_id, allocation, created_by,
    posted_at, posted_by, reviewed_at, reviewed_by, matched_at,
    payment_provider, provider_transaction_id, provider_payload
  ) VALUES (
    _transaction_date, _description, _amount, 0, 0, 'posted', 1,
    CASE WHEN _provider_payload IS NULL THEN 'Manual historical entry' ELSE 'Posted via Paste Payment SMS tool' END,
    v_loan.client_id, v_loan.id,
    jsonb_build_object('penalty', v_penalty, 'interest', v_interest, 'principal', v_principal, 'unallocated', 0),
    v_uid, now(), v_uid, now(), v_uid, now(),
    CASE WHEN _provider_payload IS NULL THEN NULL ELSE 'manual_sms' END,
    NULLIF(trim(_provider_transaction_id), ''), _provider_payload
  ) RETURNING id INTO v_tx_id;
  UPDATE public.loans SET
    outstanding_penalty = COALESCE(outstanding_penalty, 0) - v_penalty,
    outstanding_interest = COALESCE(outstanding_interest, 0) - v_interest,
    outstanding_principal = COALESCE(outstanding_principal, 0) - v_principal,
    status = CASE WHEN v_remaining_balance <= 0.009 THEN 'closed' ELSE status END,
    updated_at = now()
  WHERE id = v_loan.id;
  IF v_unallocated > 0 THEN
    v_over := public.handle_overpayment(v_loan.client_id, v_loan.id, v_tx_id, v_unallocated);
    UPDATE public.transactions SET allocation = allocation || jsonb_build_object('processing_fee', v_over->'fee', 'client_credit', v_over->'credit')
    WHERE id = v_tx_id;
  END IF;
  RETURN v_tx_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.disburse_approved_loan(_application_id uuid, _disbursed_at timestamp with time zone, _due_date timestamp with time zone, _override_reason text DEFAULT NULL::text)
 RETURNS uuid LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE
  v_app public.loan_applications%ROWTYPE; v_loan_id uuid; v_uid uuid := auth.uid();
  v_credit numeric; v_int numeric; v_prin numeric;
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

  -- Mark prepaid processing fees as used by this loan
  UPDATE public.client_credits SET applied_loan_id = v_loan_id
  WHERE client_id = v_app.client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL;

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