CREATE OR REPLACE FUNCTION public.disburse_approved_loan(
  _application_id uuid,
  _disbursed_at timestamptz,
  _due_date timestamptz,
  _override_reason text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.loan_applications%ROWTYPE;
  v_loan_id uuid;
  v_uid uuid := auth.uid();
BEGIN
  IF NOT public.can_modify_transactions(v_uid) THEN
    RAISE EXCEPTION 'Only admin or back office can disburse loans';
  END IF;

  SELECT * INTO v_app FROM public.loan_applications
  WHERE id = _application_id FOR UPDATE;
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

  UPDATE public.loan_applications
  SET status = 'active', disbursed_loan_id = v_loan_id
  WHERE id = v_app.id;

  INSERT INTO public.transactions (
    transaction_date, description, debit, credit, running_balance, match_status,
    match_confidence, match_reason, client_id, loan_id, created_by, posted_at, posted_by
  ) VALUES (
    _disbursed_at,
    'Disbursement to ' || v_app.client_code || ' — KES ' || v_app.principal::text,
    v_app.principal, 0, 0, 'posted', 1, 'Loan disbursement',
    v_app.client_id, v_loan_id, v_uid, now(), v_uid
  );

  RETURN v_loan_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.post_existing_payment(
  _transaction_id uuid,
  _client_id uuid,
  _loan_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_uid uuid := auth.uid();
  v_amount numeric;
  v_remaining numeric;
  v_penalty numeric;
  v_interest numeric;
  v_principal numeric;
  v_unallocated numeric;
  v_new_total numeric;
BEGIN
  IF NOT public.can_modify_transactions(v_uid) THEN
    RAISE EXCEPTION 'Only admin or back office can post payments';
  END IF;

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
  v_penalty := LEAST(v_remaining, COALESCE(v_loan.outstanding_penalty, 0));
  v_remaining := v_remaining - v_penalty;
  v_interest := LEAST(v_remaining, COALESCE(v_loan.outstanding_interest, 0));
  v_remaining := v_remaining - v_interest;
  v_principal := LEAST(v_remaining, COALESCE(v_loan.outstanding_principal, 0));
  v_unallocated := GREATEST(0, v_remaining - v_principal);
  v_new_total := GREATEST(0, COALESCE(v_loan.total_due, 0) - v_penalty - v_interest - v_principal);

  UPDATE public.loans SET
    outstanding_penalty = COALESCE(outstanding_penalty, 0) - v_penalty,
    outstanding_interest = COALESCE(outstanding_interest, 0) - v_interest,
    outstanding_principal = COALESCE(outstanding_principal, 0) - v_principal,
    total_due = v_new_total,
    status = CASE WHEN v_new_total <= 0.009 THEN 'closed' ELSE status END,
    updated_at = now()
  WHERE id = _loan_id;

  UPDATE public.transactions SET
    client_id = _client_id, loan_id = _loan_id, match_status = 'posted',
    allocation = jsonb_build_object('penalty', v_penalty, 'interest', v_interest, 'principal', v_principal, 'unallocated', v_unallocated),
    posted_at = now(), posted_by = v_uid, reviewed_at = now(), reviewed_by = v_uid,
    updated_by = v_uid, matched_at = now()
  WHERE id = _transaction_id;

  IF v_unallocated > 0 THEN
    INSERT INTO public.suspense_notes(transaction_id, note, suggested_client_ids, created_by)
    VALUES (_transaction_id, 'Overpayment: KES ' || v_unallocated::text || ' was not applied. Manual handling required.', ARRAY[_client_id], v_uid);
  END IF;

  RETURN jsonb_build_object('penalty', v_penalty, 'interest', v_interest, 'principal', v_principal, 'unallocated', v_unallocated);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_manual_payment(
  _loan_id uuid,
  _amount numeric,
  _transaction_date timestamptz,
  _description text,
  _provider_transaction_id text DEFAULT NULL,
  _provider_payload jsonb DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_loan public.loans%ROWTYPE;
  v_tx_id uuid;
  v_uid uuid := auth.uid();
  v_remaining numeric;
  v_penalty numeric;
  v_interest numeric;
  v_principal numeric;
  v_unallocated numeric;
  v_new_total numeric;
BEGIN
  IF NOT public.can_modify_transactions(v_uid) THEN
    RAISE EXCEPTION 'Only admin or back office can record repayments';
  END IF;
  IF _amount <= 0 THEN RAISE EXCEPTION 'Payment amount must be positive'; END IF;
  IF _transaction_date > now() THEN RAISE EXCEPTION 'Payment date cannot be in the future'; END IF;

  SELECT * INTO v_loan FROM public.loans WHERE id = _loan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan not found'; END IF;
  IF v_loan.status NOT IN ('active', 'overdue') THEN RAISE EXCEPTION 'Payments can only be posted to active or overdue loans'; END IF;

  v_remaining := _amount;
  v_penalty := LEAST(v_remaining, COALESCE(v_loan.outstanding_penalty, 0));
  v_remaining := v_remaining - v_penalty;
  v_interest := LEAST(v_remaining, COALESCE(v_loan.outstanding_interest, 0));
  v_remaining := v_remaining - v_interest;
  v_principal := LEAST(v_remaining, COALESCE(v_loan.outstanding_principal, 0));
  v_unallocated := GREATEST(0, v_remaining - v_principal);
  IF v_unallocated > 0 THEN RAISE EXCEPTION 'Payment exceeds the outstanding loan balance'; END IF;
  v_new_total := GREATEST(0, COALESCE(v_loan.total_due, 0) - v_penalty - v_interest - v_principal);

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
    total_due = v_new_total,
    status = CASE WHEN v_new_total <= 0.009 THEN 'closed' ELSE status END,
    updated_at = now()
  WHERE id = v_loan.id;

  RETURN v_tx_id;
END;
$$;

REVOKE ALL ON FUNCTION public.disburse_approved_loan(uuid, timestamptz, timestamptz, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_existing_payment(uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_manual_payment(uuid, numeric, timestamptz, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.disburse_approved_loan(uuid, timestamptz, timestamptz, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_existing_payment(uuid, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_manual_payment(uuid, numeric, timestamptz, text, text, jsonb) TO authenticated, service_role;