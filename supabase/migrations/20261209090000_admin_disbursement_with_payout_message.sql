-- Disbursement: admin only, records the bank/M-Pesa payout message, and settles fees explicitly:
--   fees already paid (set aside) are used first; what's left is either deducted from the payout,
--   confirmed paid outside the system, or collected later (from the next payment).

-- What's been paid toward the next loan's fees, item by item.
CREATE OR REPLACE FUNCTION public.client_fees_due_before_payout(_client_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
  WITH s AS (SELECT value v FROM public.app_settings WHERE key = 'fees'),
  c AS (
    SELECT NOT EXISTS (SELECT 1 FROM public.loans WHERE client_id = _client_id AND status <> 'reversed') AS is_new,
           (SELECT COALESCE(SUM(amount), 0) FROM public.client_credits
             WHERE client_id = _client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL) AS prepaid,
           (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                     'amount', cc.amount, 'at', COALESCE(t.transaction_date, cc.created_at),
                     'ref', t.provider_transaction_id, 'reason', cc.reason) ORDER BY cc.created_at), '[]'::jsonb)
              FROM public.client_credits cc LEFT JOIN public.transactions t ON t.id = cc.source_transaction_id
             WHERE cc.client_id = _client_id AND cc.kind = 'fee_prepaid' AND cc.applied_loan_id IS NULL) AS paid_items
  ),
  f AS (
    SELECT c.*, CASE WHEN c.is_new THEN COALESCE((s.v->>'registrationFee')::numeric, 200) ELSE 0 END AS reg,
           COALESCE((s.v->>'processingFee')::numeric, 500) AS proc
    FROM s, c
  )
  SELECT jsonb_build_object(
    'is_new', f.is_new, 'registration', f.reg, 'processing', f.proc,
    'prepaid', f.prepaid, 'paid_items', f.paid_items,
    'to_pay', GREATEST(0, f.reg + f.proc - f.prepaid))
  FROM f;
$function$;

DROP FUNCTION IF EXISTS public.disburse_approved_loan(uuid, timestamptz, timestamptz, text, boolean);

CREATE OR REPLACE FUNCTION public.disburse_approved_loan(
  _application_id uuid, _disbursed_at timestamptz, _due_date timestamptz,
  _override_reason text DEFAULT NULL,
  _fees_mode text DEFAULT 'collect_later',   -- deducted | paid_outside | collect_later
  _payout jsonb DEFAULT NULL                 -- {amount, mpesa_code, bank_ref, phone, payee_name, message}
)
RETURNS uuid
LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE
  v_app public.loan_applications%ROWTYPE; v_loan_id uuid; v_uid uuid := auth.uid();
  v_credit numeric; v_int numeric; v_prin numeric; v_prepaid numeric; v_used numeric;
  v_fees_left numeric; v_deducted numeric := 0; v_sent numeric; v_code text; v_tx uuid;
BEGIN
  IF NOT public.has_role(v_uid, 'admin') THEN RAISE EXCEPTION 'Only an admin can disburse loans'; END IF;
  IF _fees_mode NOT IN ('deducted', 'paid_outside', 'collect_later') THEN
    RAISE EXCEPTION 'Unknown fee option %', _fees_mode;
  END IF;
  SELECT * INTO v_app FROM public.loan_applications WHERE id = _application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan application not found'; END IF;
  IF v_app.status <> 'approved' THEN RAISE EXCEPTION 'Only approved applications can be disbursed'; END IF;
  IF v_app.disbursed_loan_id IS NOT NULL THEN RAISE EXCEPTION 'This application has already been disbursed'; END IF;
  IF _due_date <= _disbursed_at THEN RAISE EXCEPTION 'Due date must be after disbursement date'; END IF;

  v_code := NULLIF(upper(trim(COALESCE(_payout->>'mpesa_code', ''))), '');
  IF v_code IS NOT NULL AND EXISTS (SELECT 1 FROM public.transactions WHERE provider_transaction_id = v_code) THEN
    RAISE EXCEPTION 'The payout with M-Pesa code % is already recorded', v_code;
  END IF;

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

  -- Fees: what's owed for this loan, paid first from fees the client already paid (set aside).
  PERFORM public.ensure_loan_fees(v_loan_id);
  SELECT COALESCE(SUM(amount), 0) INTO v_prepaid FROM public.client_credits
   WHERE client_id = v_app.client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL;
  v_used := public.pay_loan_fees(v_loan_id, v_prepaid, 'prepaid', NULL);
  UPDATE public.client_credits SET applied_loan_id = v_loan_id
   WHERE client_id = v_app.client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL;
  IF v_prepaid - v_used > 0.009 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_loan_id, reason, created_by)
    VALUES (v_app.client_id, 'credit', v_prepaid - v_used, v_loan_id, 'Prepaid fee above this loan''s fees, kept as credit', v_uid);
  END IF;

  SELECT COALESCE(SUM(amount_due - amount_paid), 0) INTO v_fees_left FROM public.loan_fees WHERE loan_id = v_loan_id;
  IF v_fees_left > 0.009 THEN
    IF _fees_mode = 'deducted' THEN
      v_deducted := public.pay_loan_fees(v_loan_id, v_fees_left, 'deducted_from_payout', NULL);
    ELSIF _fees_mode = 'paid_outside' THEN
      PERFORM public.pay_loan_fees(v_loan_id, v_fees_left, 'before_payout', NULL);
    END IF;
  END IF;

  -- Cash out: the amount on the payout message, else principal less fees deducted.
  v_sent := COALESCE(NULLIF(_payout->>'amount', '')::numeric, v_app.principal - v_deducted);
  INSERT INTO public.transactions (
    transaction_date, description, debit, credit, running_balance, match_status,
    match_confidence, match_reason, client_id, loan_id, created_by, posted_at, posted_by,
    provider_transaction_id, payment_provider, provider_payload
  ) VALUES (
    _disbursed_at,
    'Disbursement to ' || v_app.client_code || ' — KES ' || v_app.principal::text
      || CASE WHEN v_deducted > 0 THEN ' (KES ' || v_deducted::text || ' fees deducted, KES ' || v_sent::text || ' sent)' ELSE '' END,
    v_sent, 0, 0, 'posted', 1, 'Loan disbursement', v_app.client_id, v_loan_id, v_uid, now(), v_uid,
    v_code, CASE WHEN v_code IS NOT NULL THEN 'mpesa_payout' END,
    CASE WHEN _payout IS NOT NULL THEN jsonb_build_object(
      'original_message', _payout->>'message', 'payout', _payout - 'message', 'tz', 'eat',
      'fees_deducted', v_deducted, 'fees_mode', _fees_mode) END
  ) RETURNING id INTO v_tx;
  IF v_deducted > 0 THEN
    UPDATE public.loan_fees SET source_transaction_id = v_tx
     WHERE loan_id = v_loan_id AND paid_via LIKE '%deducted_from_payout%';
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
REVOKE ALL ON FUNCTION public.disburse_approved_loan(uuid, timestamptz, timestamptz, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.disburse_approved_loan(uuid, timestamptz, timestamptz, text, text, jsonb) TO authenticated;
