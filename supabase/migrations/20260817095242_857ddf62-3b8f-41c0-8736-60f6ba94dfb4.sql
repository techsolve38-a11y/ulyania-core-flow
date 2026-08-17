ALTER TABLE public.loans
  ADD COLUMN IF NOT EXISTS duplicate_override_reason text,
  ADD COLUMN IF NOT EXISTS duplicate_override_by uuid;

CREATE OR REPLACE FUNCTION public.prevent_duplicate_active_loan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_existing int;
BEGIN
  SELECT count(*) INTO v_existing
  FROM public.loans l
  WHERE l.client_id = NEW.client_id
    AND l.id <> NEW.id
    AND l.status IN ('active','overdue')
    AND (COALESCE(l.outstanding_principal,0) + COALESCE(l.outstanding_interest,0) + COALESCE(l.outstanding_penalty,0)) > 0;

  IF v_existing > 0 THEN
    IF NEW.duplicate_override_reason IS NOT NULL
       AND length(trim(NEW.duplicate_override_reason)) >= 10
       AND public.has_role(auth.uid(), 'admin'::app_role) THEN
      NEW.duplicate_override_by := auth.uid();
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'This client still has an active loan with an outstanding balance. An admin override with a reason is required to issue another loan.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_duplicate_active_loan_trigger ON public.loans;
CREATE TRIGGER prevent_duplicate_active_loan_trigger
BEFORE INSERT ON public.loans
FOR EACH ROW EXECUTE FUNCTION public.prevent_duplicate_active_loan();

REVOKE ALL ON FUNCTION public.prevent_duplicate_active_loan() FROM PUBLIC, anon;