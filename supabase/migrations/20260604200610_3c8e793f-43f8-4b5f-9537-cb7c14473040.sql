
ALTER TABLE public.loans
  ADD COLUMN IF NOT EXISTS reversed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reversed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS reversal_reason text;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS reversal_of uuid REFERENCES public.transactions(id);

CREATE INDEX IF NOT EXISTS idx_transactions_reversal_of ON public.transactions(reversal_of);

CREATE OR REPLACE FUNCTION public.reverse_loan(_loan_id uuid, _reason text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_loan record;
  v_uid uuid := auth.uid();
  v_repayments numeric := 0;
  v_now timestamptz := now();
  v_tx record;
BEGIN
  IF NOT (public.has_role(v_uid, 'admin'::app_role) OR public.has_role(v_uid, 'back_office'::app_role)) THEN
    RAISE EXCEPTION 'Only admin or back office can reverse a loan';
  END IF;

  IF _reason IS NULL OR length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'A reversal reason of at least 10 characters is required';
  END IF;

  SELECT * INTO v_loan FROM public.loans WHERE id = _loan_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan not found';
  END IF;

  IF v_loan.disbursed_at IS NULL THEN
    RAISE EXCEPTION 'Loan has not been disbursed — delete the application instead';
  END IF;

  IF v_loan.status = 'reversed' THEN
    RAISE EXCEPTION 'Loan is already reversed';
  END IF;

  -- Reverse every existing transaction tied to this loan by mirroring debit<->credit.
  -- This collapses both the disbursement (debit) and any repayments (credits) to zero.
  FOR v_tx IN
    SELECT id, debit, credit, client_id, description
    FROM public.transactions
    WHERE loan_id = _loan_id
      AND reversal_of IS NULL
  LOOP
    INSERT INTO public.transactions (
      transaction_date, description, debit, credit, running_balance,
      match_status, match_confidence, match_reason,
      client_id, loan_id, reversal_of,
      created_by, posted_at, posted_by
    ) VALUES (
      v_now,
      'Reversal of: ' || COALESCE(v_tx.description, v_tx.id::text),
      COALESCE(v_tx.credit, 0),
      COALESCE(v_tx.debit, 0),
      0,
      'posted', 1, 'Loan reversal',
      v_tx.client_id, _loan_id, v_tx.id,
      v_uid, v_now, v_uid
    );

    v_repayments := v_repayments + COALESCE(v_tx.credit, 0);
  END LOOP;

  -- If the client paid anything, issue an explicit refund line (cash out).
  IF v_repayments > 0 THEN
    INSERT INTO public.transactions (
      transaction_date, description, debit, credit, running_balance,
      match_status, match_confidence, match_reason,
      client_id, loan_id,
      created_by, posted_at, posted_by
    ) VALUES (
      v_now,
      'Refund to client on loan reversal — KES ' || v_repayments::text,
      v_repayments, 0, 0,
      'posted', 1, 'Loan reversal refund',
      v_loan.client_id, _loan_id,
      v_uid, v_now, v_uid
    );
  END IF;

  UPDATE public.loans
  SET status = 'reversed',
      outstanding_principal = 0,
      outstanding_interest = 0,
      outstanding_penalty = 0,
      total_due = 0,
      reversed_at = v_now,
      reversed_by = v_uid,
      reversal_reason = _reason,
      updated_at = v_now
  WHERE id = _loan_id;

  UPDATE public.loan_applications
  SET status = 'reversed',
      updated_at = v_now
  WHERE disbursed_loan_id = _loan_id;

  RETURN _loan_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reverse_loan(uuid, text) FROM public;
GRANT EXECUTE ON FUNCTION public.reverse_loan(uuid, text) TO authenticated;
