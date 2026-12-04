-- Names of everyone who appears in the activity log (admins only), including staff
-- without a profile row and deleted accounts.
CREATE OR REPLACE FUNCTION public.admin_staff_directory()
RETURNS TABLE (user_id uuid, name text, email text, role text, deleted boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'auth'
AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only an admin can view staff details'; END IF;
  RETURN QUERY
  WITH ids AS (
    SELECT id AS uid FROM auth.users WHERE email NOT LIKE '%@example.invalid'
    UNION SELECT DISTINCT a.user_id FROM public.audit_log a WHERE a.user_id IS NOT NULL
  )
  SELECT ids.uid,
         COALESCE(p.full_name, u.raw_user_meta_data->>'full_name', u.email, last_login.username, 'Deleted account')::text,
         COALESCE(u.email, last_login.username)::text,
         (SELECT r.role::text FROM public.user_roles r WHERE r.user_id = ids.uid LIMIT 1),
         u.id IS NULL
  FROM ids
  LEFT JOIN auth.users u ON u.id = ids.uid
  LEFT JOIN public.profiles p ON p.user_id = ids.uid
  LEFT JOIN LATERAL (
    SELECT e.payload->>'actor_username' AS username FROM auth.audit_log_entries e
    WHERE e.payload->>'actor_id' = ids.uid::text AND e.payload->>'actor_username' IS NOT NULL
    ORDER BY e.created_at DESC LIMIT 1
  ) last_login ON true;
END; $$;
REVOKE ALL ON FUNCTION public.admin_staff_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_staff_directory() TO authenticated;
