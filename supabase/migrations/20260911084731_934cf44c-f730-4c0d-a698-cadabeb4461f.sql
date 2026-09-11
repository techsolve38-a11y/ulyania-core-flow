CREATE OR REPLACE FUNCTION public.post_existing_payment(
  _transaction_id uuid,
  _client_id uuid,
  _loan_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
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
  v_remaining_balance numeric;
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
SECURITY INVOKER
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
  v_remaining_balance numeric;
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
  IF v_unallocated > 0 THEN RAISE EXCEPTION 'Payment exceeds the outstanding loan balance'; END IF;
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
  RETURN v_tx_id;
END;
$$;