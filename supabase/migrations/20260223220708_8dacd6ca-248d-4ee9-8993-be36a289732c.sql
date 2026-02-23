-- Allow client access for users with allowed roles OR users without any role yet
CREATE OR REPLACE FUNCTION public.can_access_clients(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role IN ('admin', 'back_office', 'field_officer')
  )
  OR NOT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
  );
$$;

-- Replace clients SELECT policy
DROP POLICY IF EXISTS "Users with roles can view clients" ON public.clients;
CREATE POLICY "Users can view clients by role or fallback"
ON public.clients
FOR SELECT
USING (public.can_access_clients(auth.uid()));

-- Replace clients INSERT policy
DROP POLICY IF EXISTS "Admin and back_office can insert clients" ON public.clients;
CREATE POLICY "Users can insert clients by role or fallback"
ON public.clients
FOR INSERT
WITH CHECK (public.can_access_clients(auth.uid()));