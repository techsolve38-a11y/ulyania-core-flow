
-- Tighten INSERT policy to role-based access
DROP POLICY IF EXISTS "Authenticated users can create loan applications" ON public.loan_applications;
CREATE POLICY "Authenticated users can create loan applications"
ON public.loan_applications FOR INSERT
TO authenticated
WITH CHECK (can_access_clients(auth.uid()));

-- Tighten UPDATE policy to role-based access
DROP POLICY IF EXISTS "Authenticated users can update loan applications" ON public.loan_applications;
CREATE POLICY "Authenticated users can update loan applications"
ON public.loan_applications FOR UPDATE
TO authenticated
USING (can_modify_transactions(auth.uid()));
