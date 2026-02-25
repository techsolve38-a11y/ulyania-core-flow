
-- Drop the restrictive policies
DROP POLICY IF EXISTS "Authenticated users can create loan applications" ON public.loan_applications;
DROP POLICY IF EXISTS "Authenticated users can update loan applications" ON public.loan_applications;
DROP POLICY IF EXISTS "Authenticated users can view loan applications" ON public.loan_applications;

-- Recreate as permissive policies
CREATE POLICY "Authenticated users can view loan applications"
ON public.loan_applications FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can create loan applications"
ON public.loan_applications FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update loan applications"
ON public.loan_applications FOR UPDATE
TO authenticated
USING (true);
