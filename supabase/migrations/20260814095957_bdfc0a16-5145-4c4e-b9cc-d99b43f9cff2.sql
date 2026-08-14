REVOKE EXECUTE ON FUNCTION public.reverse_loan(uuid, text) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_delete_loan(uuid) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.reverse_loan(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_loan(uuid) TO authenticated, service_role;