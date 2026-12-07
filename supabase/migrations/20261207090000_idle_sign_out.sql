-- Automatic sign-out after inactivity: the app records it so admins see it in Activity Log → Sign-ins.

CREATE OR REPLACE FUNCTION public.log_idle_sign_out(_minutes int)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;
  INSERT INTO public.audit_log(user_id, action, table_name, summary)
  VALUES (auth.uid(), 'idle_logout', 'auth_sessions',
          format('Signed out automatically after %s minutes without activity', GREATEST(_minutes, 1)));
END; $$;
REVOKE ALL ON FUNCTION public.log_idle_sign_out(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_idle_sign_out(int) TO authenticated;

-- Sign-in history now includes automatic sign-outs (and drops the plain "logout" that follows each one).
CREATE OR REPLACE FUNCTION public.admin_sign_in_history(_since timestamptz DEFAULT now() - interval '90 days')
RETURNS TABLE(at timestamptz, user_id uuid, email text, action text, ip text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'auth'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only an admin can view sign-in history'; END IF;
  RETURN QUERY
  SELECT * FROM (
    SELECT e.created_at, NULLIF(e.payload->>'actor_id', '')::uuid, (e.payload->>'actor_username')::text,
           (e.payload->>'action')::text, e.ip_address::text
    FROM auth.audit_log_entries e
    WHERE e.created_at >= _since
      AND e.payload->>'action' IN ('login', 'logout', 'user_recovery_requested', 'user_updated_password')
      AND COALESCE(e.payload->>'actor_username', '') NOT LIKE '%@example.invalid'   -- automated test accounts
      AND NOT (e.payload->>'action' = 'logout' AND EXISTS (
        SELECT 1 FROM public.audit_log a
        WHERE a.action = 'idle_logout' AND a.user_id::text = e.payload->>'actor_id'
          AND e.created_at BETWEEN a.at - interval '5 seconds' AND a.at + interval '30 seconds'))
    UNION ALL
    SELECT a.at, a.user_id, u.email::text, 'idle_logout'::text, NULL::text
    FROM public.audit_log a LEFT JOIN auth.users u ON u.id = a.user_id
    WHERE a.action = 'idle_logout' AND a.at >= _since
      AND COALESCE(u.email, '') NOT LIKE '%@example.invalid'
  ) h
  ORDER BY 1 DESC
  LIMIT 2000;
END; $function$;
