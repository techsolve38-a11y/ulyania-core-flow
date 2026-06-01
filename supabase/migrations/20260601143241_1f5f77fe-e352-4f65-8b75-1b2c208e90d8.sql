
-- 1) loan_applications: restrict INSERT/UPDATE to staff roles
DROP POLICY IF EXISTS "Authenticated users can create loan applications" ON public.loan_applications;
DROP POLICY IF EXISTS "Authenticated users can update loan applications" ON public.loan_applications;

CREATE POLICY "Staff can create loan applications"
ON public.loan_applications
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR public.has_role(auth.uid(), 'back_office')
  OR public.has_role(auth.uid(), 'field_officer')
);

CREATE POLICY "Admin and back_office can update loan applications"
ON public.loan_applications
FOR UPDATE
TO authenticated
USING (public.can_modify_transactions(auth.uid()))
WITH CHECK (public.can_modify_transactions(auth.uid()));

-- 2) profiles: restrict SELECT to own profile or admin
DROP POLICY IF EXISTS "Authenticated users can view profiles" ON public.profiles;

CREATE POLICY "Users can view own profile or admins all"
ON public.profiles
FOR SELECT
TO authenticated
USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

-- 3) storage: tighten loan-documents bucket
DROP POLICY IF EXISTS "Authenticated users can upload loan documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can view loan documents" ON storage.objects;

CREATE POLICY "Staff can upload loan documents"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'loan-documents'
  AND (
    public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'back_office')
    OR public.has_role(auth.uid(), 'field_officer')
  )
);

CREATE POLICY "Admin and back_office can view loan documents"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'loan-documents'
  AND (
    public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'back_office')
  )
);

-- 4) Remove loans table from realtime publication (no realtime usage in app)
ALTER PUBLICATION supabase_realtime DROP TABLE public.loans;

-- 5) Lock down SECURITY DEFINER functions from anon, and restrict admin job
REVOKE EXECUTE ON FUNCTION public.apply_overdue_penalties() FROM anon, authenticated, PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_overdue_penalties() TO service_role;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, app_role) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_admin(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.can_modify_transactions(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.can_view_transactions(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.can_access_clients(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_assigned_officer(uuid, uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.match_clients_by_name(text, integer) FROM anon, PUBLIC;
