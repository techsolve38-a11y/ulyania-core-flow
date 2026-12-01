-- Loan limit rules affect every client's borrowing, so only admins may change them.
CREATE OR REPLACE FUNCTION public.guard_admin_only_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE k text := COALESCE(NEW.key, OLD.key);
BEGIN
  IF k = 'loan_limits' AND auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can change the loan limit rules';
  END IF;
  RETURN COALESCE(NEW, OLD);
END; $$;
DROP TRIGGER IF EXISTS guard_admin_only_settings ON public.app_settings;
CREATE TRIGGER guard_admin_only_settings BEFORE INSERT OR UPDATE OR DELETE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.guard_admin_only_settings();
