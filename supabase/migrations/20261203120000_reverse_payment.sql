-- Admin can reverse a single recorded payment (wrong client, entered twice, ...).
-- The original stays in the ledger marked 'reversed' with a mirror entry; the loan
-- balance/status, fees and held credit from that payment are put back.

ALTER TABLE public.fee_payments ADD COLUMN IF NOT EXISTS reversed_at timestamptz;
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS reversed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reversed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reversal_reason text;

CREATE OR REPLACE FUNCTION public.reverse_payment(_transaction_id uuid, _reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  t public.transactions%ROWTYPE;
  l public.loans%ROWTYPE;
  a jsonb;
  v_pen numeric := 0; v_int numeric := 0; v_prin numeric := 0;
  v_fee_prepaid numeric := 0; v_credit numeric := 0; v_credit_balance numeric := 0;
  v_loan_fees numeric := 0; v_left numeric; f record; v_take numeric;
  v_rev uuid; v_new_status text := NULL;
BEGIN
  IF NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only an admin can reverse a payment';
  END IF;
  IF length(trim(COALESCE(_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'Give a reason for reversing this payment';
  END IF;

  SELECT * INTO t FROM public.transactions WHERE id = _transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF t.reversal_of IS NOT NULL THEN RAISE EXCEPTION 'This is a reversal entry, not a payment'; END IF;
  IF t.match_status = 'reversed' OR EXISTS (SELECT 1 FROM public.transactions x WHERE x.reversal_of = t.id) THEN
    RAISE EXCEPTION 'This payment has already been reversed';
  END IF;
  IF t.match_status <> 'posted' OR COALESCE(t.credit, 0) <= 0 THEN
    RAISE EXCEPTION 'Only posted incoming payments can be reversed';
  END IF;
  IF t.payment_provider = 'client_credit' THEN
    RAISE EXCEPTION 'This entry applies held credit to a loan (no cash). It can''t be reversed on its own.';
  END IF;

  -- 1) Overpayment / fee effects of this payment.
  SELECT COALESCE(SUM(amount), 0) INTO v_fee_prepaid FROM public.client_credits
   WHERE source_transaction_id = t.id AND kind = 'fee_prepaid' AND amount > 0;
  IF EXISTS (SELECT 1 FROM public.client_credits WHERE source_transaction_id = t.id AND kind = 'fee_prepaid'
             AND amount > 0 AND applied_loan_id IS NOT NULL) THEN
    RAISE EXCEPTION 'The fee from this payment was already used for a later loan. Reverse that loan first, or correct it by hand.';
  END IF;
  SELECT COALESCE(SUM(amount), 0) INTO v_credit FROM public.client_credits
   WHERE source_transaction_id = t.id AND kind = 'credit' AND amount > 0;
  IF v_credit > 0 THEN
    SELECT COALESCE(SUM(amount), 0) INTO v_credit_balance FROM public.client_credits
     WHERE client_id = t.client_id AND kind = 'credit';
    IF v_credit_balance + 0.009 < v_credit THEN
      RAISE EXCEPTION 'The extra from this payment (KES %) was already applied to a later loan. Reverse that loan first, or correct it by hand.', v_credit;
    END IF;
  END IF;

  -- 2) Put the loan back.
  IF t.loan_id IS NOT NULL THEN
    SELECT * INTO l FROM public.loans WHERE id = t.loan_id FOR UPDATE;
    IF l.status = 'reversed' THEN RAISE EXCEPTION 'The loan this payment belongs to has been reversed'; END IF;
    a := t.allocation;
    IF a IS NULL OR NOT (a ? 'principal') THEN
      RAISE EXCEPTION 'This older payment has no record of how it was split across the loan, so it can''t be reversed automatically.';
    END IF;
    v_pen  := COALESCE((a->>'penalty')::numeric, 0);
    v_int  := COALESCE((a->>'interest')::numeric, 0);
    v_prin := COALESCE((a->>'principal')::numeric, 0);
    IF l.status = 'closed' THEN
      v_new_status := CASE WHEN l.due_date IS NOT NULL AND l.due_date < now() THEN 'overdue' ELSE 'active' END;
    END IF;
    UPDATE public.loans SET
      outstanding_penalty   = COALESCE(outstanding_penalty, 0) + v_pen,
      outstanding_interest  = COALESCE(outstanding_interest, 0) + v_int,
      outstanding_principal = COALESCE(outstanding_principal, 0) + v_prin,
      status = COALESCE(v_new_status, status),
      updated_at = now()
    WHERE id = l.id;

    -- Fees on this loan that this payment had covered.
    SELECT COALESCE(SUM(amount), 0) INTO v_loan_fees FROM public.fee_payments
     WHERE source_transaction_id = t.id AND loan_id = t.loan_id AND reversed_at IS NULL;
    v_left := v_loan_fees;
    FOR f IN SELECT * FROM public.loan_fees WHERE loan_id = t.loan_id AND amount_paid > 0
             ORDER BY CASE kind WHEN 'processing' THEN 0 ELSE 1 END FOR UPDATE LOOP
      EXIT WHEN v_left <= 0.009;
      v_take := LEAST(v_left, f.amount_paid);
      UPDATE public.loan_fees SET amount_paid = amount_paid - v_take WHERE id = f.id;
      v_left := v_left - v_take;
    END LOOP;
  END IF;

  -- 3) Undo fee set aside / held credit (offset rows keep the history).
  IF v_fee_prepaid > 0 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, reason, created_by)
    VALUES (t.client_id, 'fee_prepaid', -v_fee_prepaid, t.id, 'Payment reversed: ' || trim(_reason), v_uid);
  END IF;
  IF v_credit > 0 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, reason, created_by)
    VALUES (t.client_id, 'credit', -v_credit, t.id, 'Payment reversed: ' || trim(_reason), v_uid);
  END IF;
  UPDATE public.fee_payments SET reversed_at = now() WHERE source_transaction_id = t.id AND reversed_at IS NULL;

  -- 4) Ledger: mirror entry, original marked reversed; free the reference code for re-posting.
  INSERT INTO public.transactions (
    transaction_date, description, debit, credit, running_balance, match_status, match_confidence, match_reason,
    client_id, loan_id, reversal_of, created_by, posted_at, posted_by, reversal_reason, reversed_at, reversed_by
  ) VALUES (
    now(), 'Reversal of: ' || COALESCE(t.description, t.id::text), t.credit, 0, 0, 'reversed', 1, 'Payment reversal',
    t.client_id, t.loan_id, t.id, v_uid, now(), v_uid, trim(_reason), now(), v_uid
  ) RETURNING id INTO v_rev;
  UPDATE public.transactions SET
    match_status = 'reversed',
    reversed_at = now(), reversed_by = v_uid, reversal_reason = trim(_reason),
    provider_payload = COALESCE(provider_payload, '{}'::jsonb)
                       || jsonb_build_object('reversed_provider_transaction_id', provider_transaction_id),
    provider_transaction_id = NULL
  WHERE id = t.id;

  RETURN jsonb_build_object(
    'reversal_id', v_rev, 'loan_id', t.loan_id, 'loan_status', COALESCE(v_new_status, l.status),
    'restored', jsonb_build_object('penalty', v_pen, 'interest', v_int, 'principal', v_prin),
    'fees_undone', v_loan_fees + v_fee_prepaid, 'credit_undone', v_credit);
END; $$;
REVOKE ALL ON FUNCTION public.reverse_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_payment(uuid, text) TO authenticated;
