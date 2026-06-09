
-- 1. Revoke EXECUTE on SECURITY DEFINER helper functions from anon/public
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_admin(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_modify_transactions(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_assigned_officer(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_modify_transactions(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_officer(uuid, uuid) TO authenticated, service_role;

-- 2. Tighten "Field officers view own submissions" transactions policy
DROP POLICY IF EXISTS "Field officers view own submissions" ON public.transactions;
CREATE POLICY "Field officers view own submissions"
ON public.transactions
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'field_officer'::app_role)
  AND created_by = auth.uid()
);

-- 3. Add explicit UPDATE/DELETE policies on loan-documents storage bucket
DROP POLICY IF EXISTS "Admin and back_office can update loan documents" ON storage.objects;
CREATE POLICY "Admin and back_office can update loan documents"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'loan-documents'
  AND (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'back_office'::app_role))
)
WITH CHECK (
  bucket_id = 'loan-documents'
  AND (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'back_office'::app_role))
);

DROP POLICY IF EXISTS "Admin and back_office can delete loan documents" ON storage.objects;
CREATE POLICY "Admin and back_office can delete loan documents"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'loan-documents'
  AND (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'back_office'::app_role))
);
