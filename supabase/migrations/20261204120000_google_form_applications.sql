-- Salary-loan applications sent in from a Google Form (Apps Script -> google-form-application function).
-- The form proves itself with a private key only admins can see or change.

CREATE TABLE IF NOT EXISTS public.integration_tokens (
  name text PRIMARY KEY,
  token text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
ALTER TABLE public.integration_tokens ENABLE ROW LEVEL SECURITY;
-- No policies: only SECURITY DEFINER functions and the service role can read it.
REVOKE ALL ON public.integration_tokens FROM anon, authenticated;

-- Returns the form key, creating it on first use; _rotate = true replaces it (the old one stops working).
CREATE OR REPLACE FUNCTION public.admin_google_form_token(_rotate boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_token text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can see the Google Form key';
  END IF;
  SELECT token INTO v_token FROM public.integration_tokens WHERE name = 'google_form';
  IF v_token IS NULL OR _rotate THEN
    v_token := encode(extensions.gen_random_bytes(24), 'hex');
    INSERT INTO public.integration_tokens(name, token, updated_by) VALUES ('google_form', v_token, auth.uid())
    ON CONFLICT (name) DO UPDATE SET token = EXCLUDED.token, updated_at = now(), updated_by = EXCLUDED.updated_by;
  END IF;
  RETURN v_token;
END; $$;
REVOKE ALL ON FUNCTION public.admin_google_form_token(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_google_form_token(boolean) TO authenticated;

-- The same form response can never become two applications.
CREATE UNIQUE INDEX IF NOT EXISTS loan_applications_google_form_response
  ON public.loan_applications ((documents->>'google_form_response_id'))
  WHERE documents->>'google_form_response_id' IS NOT NULL;
