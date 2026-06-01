
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS assigned_officer_id uuid;
CREATE INDEX IF NOT EXISTS idx_clients_assigned_officer ON public.clients(assigned_officer_id);

CREATE OR REPLACE FUNCTION public.is_assigned_officer(_user_id uuid, _client_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clients
    WHERE id = _client_id AND assigned_officer_id = _user_id
  );
$$;

-- Clients RLS: replace permissive policies with role-scoped ones
DROP POLICY IF EXISTS "Users can view clients by role or fallback" ON public.clients;
DROP POLICY IF EXISTS "Users can insert clients by role or fallback" ON public.clients;
DROP POLICY IF EXISTS "Admin and back_office can update clients" ON public.clients;

CREATE POLICY "Staff view clients (scoped for field officers)"
ON public.clients FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.has_role(auth.uid(), 'back_office')
  OR (public.has_role(auth.uid(), 'field_officer') AND assigned_officer_id = auth.uid())
);

CREATE POLICY "Staff can insert clients"
ON public.clients FOR INSERT TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR public.has_role(auth.uid(), 'back_office')
  OR public.has_role(auth.uid(), 'field_officer')
);

CREATE POLICY "Admin and back_office can update clients"
ON public.clients FOR UPDATE TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'back_office')
);

-- Loans: scope field officer visibility to assigned clients
DROP POLICY IF EXISTS "Authenticated can view loans" ON public.loans;
CREATE POLICY "Staff view loans (scoped for field officers)"
ON public.loans FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.has_role(auth.uid(), 'back_office')
  OR (public.has_role(auth.uid(), 'field_officer') AND public.is_assigned_officer(auth.uid(), client_id))
);

-- Loan applications: same scoping
DROP POLICY IF EXISTS "Authenticated users can view loan applications" ON public.loan_applications;
CREATE POLICY "Staff view loan applications (scoped for field officers)"
ON public.loan_applications FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.has_role(auth.uid(), 'back_office')
  OR (public.has_role(auth.uid(), 'field_officer') AND public.is_assigned_officer(auth.uid(), client_id))
);
