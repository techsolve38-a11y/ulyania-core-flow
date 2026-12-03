-- Fees are recorded separately from loan repayments.
--  * fee_payments: every fee received (before payout, sent by M-Pesa ahead of a loan,
--    or taken from part of a payment).
--  * transactions.fee_amount: the part of a received payment that was fees, so
--    repayment figures = credit - fee_amount.

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS fee_amount numeric NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.fee_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id),
  loan_id uuid REFERENCES public.loans(id) ON DELETE SET NULL,     -- loan the fee is for (null until disbursed)
  kind text NOT NULL CHECK (kind IN ('registration', 'processing', 'fees')),
  amount numeric NOT NULL CHECK (amount > 0),
  -- before_payout | fee_payment (sent separately) | from_payment (part of a repayment)
  via text NOT NULL,
  source_transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  note text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fee_payments_client ON public.fee_payments (client_id);
CREATE INDEX IF NOT EXISTS idx_fee_payments_received ON public.fee_payments (received_at);

ALTER TABLE public.fee_payments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.fee_payments TO authenticated;
GRANT ALL ON public.fee_payments TO service_role;
DROP POLICY IF EXISTS "Staff view fee payments" ON public.fee_payments;
CREATE POLICY "Staff view fee payments" ON public.fee_payments FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'back_office')
         OR EXISTS (SELECT 1 FROM public.clients c WHERE c.id = fee_payments.client_id));
DROP POLICY IF EXISTS "Admin and back office record fee payments" ON public.fee_payments;
CREATE POLICY "Admin and back office record fee payments" ON public.fee_payments FOR INSERT TO authenticated
  WITH CHECK (public.can_modify_transactions(auth.uid()));

-- Past overpayments already set aside fees: record them and mark the fee part of those payments.
INSERT INTO public.fee_payments (client_id, kind, amount, via, source_transaction_id, received_at, note, created_by)
SELECT cc.client_id, 'processing', cc.amount, 'from_payment', cc.source_transaction_id,
       COALESCE(t.transaction_date, cc.created_at), 'Next loan processing fee from overpayment (recorded retroactively)', cc.created_by
FROM public.client_credits cc
LEFT JOIN public.transactions t ON t.id = cc.source_transaction_id
WHERE cc.kind = 'fee_prepaid' AND cc.amount > 0
  AND NOT EXISTS (SELECT 1 FROM public.fee_payments f WHERE f.source_transaction_id = cc.source_transaction_id AND f.amount = cc.amount);
UPDATE public.transactions t SET fee_amount = s.total
FROM (SELECT source_transaction_id, SUM(amount) total FROM public.client_credits
      WHERE kind = 'fee_prepaid' AND amount > 0 AND source_transaction_id IS NOT NULL GROUP BY 1) s
WHERE t.id = s.source_transaction_id;

-- Overpayment: unpaid fees on this loan -> next loan's processing fee -> held credit,
-- with the fee part recorded as fee payments.
CREATE OR REPLACE FUNCTION public.handle_overpayment(_client_id uuid, _loan_id uuid, _tx_id uuid, _excess numeric)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public'
AS $$
DECLARE
  v_fees jsonb; v_proc numeric; v_left numeric := _excess;
  v_this_fees numeric := 0; v_next_fee numeric := 0; v_credit numeric := 0; v_held numeric;
  v_when timestamptz;
BEGIN
  IF _excess <= 0 THEN RETURN jsonb_build_object('fee', 0, 'credit', 0, 'loan_fees', 0, 'next_loan_fee', 0); END IF;
  SELECT value INTO v_fees FROM public.app_settings WHERE key = 'fees';
  v_proc := COALESCE((v_fees->>'processingFee')::numeric, 500);
  SELECT transaction_date INTO v_when FROM public.transactions WHERE id = _tx_id;

  v_this_fees := public.pay_loan_fees(_loan_id, v_left, 'overpayment', _tx_id);
  v_left := v_left - v_this_fees;
  IF v_this_fees > 0 THEN
    INSERT INTO public.fee_payments (client_id, loan_id, kind, amount, via, source_transaction_id, received_at, note, created_by)
    VALUES (_client_id, _loan_id, 'fees', v_this_fees, 'from_payment', _tx_id, COALESCE(v_when, now()), 'Unpaid fees on this loan, from payment', auth.uid());
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_held FROM public.client_credits
   WHERE client_id = _client_id AND kind = 'fee_prepaid' AND applied_loan_id IS NULL;
  v_next_fee := LEAST(v_left, GREATEST(0, v_proc - v_held));
  IF v_next_fee > 0 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, source_loan_id, reason, created_by)
    VALUES (_client_id, 'fee_prepaid', v_next_fee, _tx_id, _loan_id, 'Processing fee for next loan, from payment', auth.uid());
    INSERT INTO public.fee_payments (client_id, kind, amount, via, source_transaction_id, received_at, note, created_by)
    VALUES (_client_id, 'processing', v_next_fee, 'from_payment', _tx_id, COALESCE(v_when, now()), 'Processing fee for next loan, from payment', auth.uid());
  END IF;
  v_left := v_left - v_next_fee;

  v_credit := v_left;
  IF v_credit > 0 THEN
    INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, source_loan_id, reason, created_by)
    VALUES (_client_id, 'credit', v_credit, _tx_id, _loan_id, 'Overpayment held as credit for next loan', auth.uid());
  END IF;

  UPDATE public.transactions SET fee_amount = fee_amount + v_this_fees + v_next_fee WHERE id = _tx_id;
  RETURN jsonb_build_object('fee', v_this_fees + v_next_fee, 'credit', v_credit,
                            'loan_fees', v_this_fees, 'next_loan_fee', v_next_fee);
END; $$;

-- A payment that is only fees (e.g. registration + processing sent before payout).
CREATE OR REPLACE FUNCTION public.record_fee_payment(
  _client_id uuid, _amount numeric, _transaction_date timestamptz, _description text,
  _provider_transaction_id text DEFAULT NULL, _provider_payload jsonb DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path TO 'public'
AS $$
DECLARE v_uid uuid := auth.uid(); v_tx uuid;
BEGIN
  IF NOT public.can_modify_transactions(v_uid) THEN RAISE EXCEPTION 'Only admin or back office can record fee payments'; END IF;
  IF _amount <= 0 THEN RAISE EXCEPTION 'Amount must be positive'; END IF;
  IF _transaction_date > now() + interval '5 minutes' THEN RAISE EXCEPTION 'Payment date cannot be in the future'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clients WHERE id = _client_id) THEN RAISE EXCEPTION 'Client not found'; END IF;

  INSERT INTO public.transactions (
    transaction_date, description, credit, debit, running_balance, match_status, match_confidence, match_reason,
    client_id, loan_id, created_by, posted_at, posted_by, reviewed_at, reviewed_by, matched_at,
    payment_provider, provider_transaction_id, provider_payload, fee_amount
  ) VALUES (
    _transaction_date, _description, _amount, 0, 0, 'posted', 1, 'Fee payment (not a loan repayment)',
    _client_id, NULL, v_uid, now(), v_uid, now(), v_uid, now(),
    'fee', NULLIF(trim(_provider_transaction_id), ''), _provider_payload, _amount
  ) RETURNING id INTO v_tx;

  -- Held for the client's next loan; used automatically at payout.
  INSERT INTO public.client_credits(client_id, kind, amount, source_transaction_id, reason, created_by)
  VALUES (_client_id, 'fee_prepaid', _amount, v_tx, 'Fees paid ahead of loan', v_uid);
  INSERT INTO public.fee_payments (client_id, kind, amount, via, source_transaction_id, received_at, note, created_by)
  VALUES (_client_id, 'fees', _amount, 'fee_payment', v_tx, _transaction_date, 'Fees sent ahead of loan', v_uid);
  RETURN v_tx;
END; $$;
REVOKE ALL ON FUNCTION public.record_fee_payment(uuid, numeric, timestamptz, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_fee_payment(uuid, numeric, timestamptz, text, text, jsonb) TO authenticated;

-- At payout, fees collected outside the app are recorded as fee payments too.
CREATE OR REPLACE FUNCTION public.record_fees_before_payout()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.paid_via IS NOT NULL AND NEW.paid_via LIKE '%before_payout%' AND NEW.paid_via <> 'assumed_before_payout'
     AND NEW.amount_paid > COALESCE(OLD.amount_paid, 0) THEN
    INSERT INTO public.fee_payments (client_id, loan_id, kind, amount, via, received_at, note, created_by)
    VALUES (NEW.client_id, NEW.loan_id, NEW.kind,
            NEW.amount_paid - CASE WHEN TG_OP = 'UPDATE' THEN COALESCE(OLD.amount_paid, 0) ELSE 0 END,
            'before_payout', now(), 'Collected before payout', auth.uid());
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS record_fees_before_payout ON public.loan_fees;
CREATE TRIGGER record_fees_before_payout AFTER INSERT OR UPDATE OF amount_paid ON public.loan_fees
  FOR EACH ROW EXECUTE FUNCTION public.record_fees_before_payout();
