-- Admin-only DELETE policies on loan_applications and loans
CREATE POLICY "Admins can delete loan_applications"
ON public.loan_applications
FOR DELETE
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can delete loans"
ON public.loans
FOR DELETE
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role));

-- Safe admin delete: only loans/applications with NO activity can be removed.
CREATE OR REPLACE FUNCTION public.admin_delete_loan(_application_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_loan_id uuid;
  v_app_status text;
  v_disbursed timestamptz;
  v_tx_count int;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'Only admins can delete loans';
  END IF;

  SELECT status, disbursed_loan_id
    INTO v_app_status, v_loan_id
  FROM public.loan_applications
  WHERE id = _application_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan application not found';
  END IF;

  IF v_loan_id IS NOT NULL THEN
    SELECT disbursed_at INTO v_disbursed FROM public.loans WHERE id = v_loan_id;
    IF v_disbursed IS NOT NULL THEN
      RAISE EXCEPTION 'Loan has been disbursed and cannot be deleted. Use a reversal/offset entry instead.';
    END IF;

    SELECT count(*) INTO v_tx_count FROM public.transactions WHERE loan_id = v_loan_id;
    IF v_tx_count > 0 THEN
      RAISE EXCEPTION 'Loan has % linked transaction(s) and cannot be deleted.', v_tx_count;
    END IF;

    DELETE FROM public.loans WHERE id = v_loan_id;
  END IF;

  DELETE FROM public.loan_applications WHERE id = _application_id;

  RETURN _application_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_loan(uuid) TO authenticated;