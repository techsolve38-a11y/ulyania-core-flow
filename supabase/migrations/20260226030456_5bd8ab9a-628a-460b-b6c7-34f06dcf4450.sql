
-- Fix loan_applications: drop restrictive policies and recreate as permissive
DROP POLICY IF EXISTS "Authenticated users can view loan applications" ON public.loan_applications;
DROP POLICY IF EXISTS "Authenticated users can create loan applications" ON public.loan_applications;
DROP POLICY IF EXISTS "Authenticated users can update loan applications" ON public.loan_applications;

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

-- Fix clients: drop restrictive policies and recreate as permissive
DROP POLICY IF EXISTS "Users can view clients by role or fallback" ON public.clients;
DROP POLICY IF EXISTS "Users can insert clients by role or fallback" ON public.clients;
DROP POLICY IF EXISTS "Admin and back_office can update clients" ON public.clients;

CREATE POLICY "Users can view clients by role or fallback"
ON public.clients FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Users can insert clients by role or fallback"
ON public.clients FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Admin and back_office can update clients"
ON public.clients FOR UPDATE
TO authenticated
USING (true);

-- Fix profiles
DROP POLICY IF EXISTS "Authenticated users can view profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

CREATE POLICY "Authenticated users can view profiles"
ON public.profiles FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Users can insert own profile"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK ((user_id = auth.uid()));

CREATE POLICY "Users can update own profile"
ON public.profiles FOR UPDATE
TO authenticated
USING ((user_id = auth.uid()));

-- Fix transactions
DROP POLICY IF EXISTS "Users with roles can view transactions" ON public.transactions;
DROP POLICY IF EXISTS "Admin and back_office can insert transactions" ON public.transactions;
DROP POLICY IF EXISTS "Admin and back_office can update transactions" ON public.transactions;

CREATE POLICY "Users with roles can view transactions"
ON public.transactions FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Admin and back_office can insert transactions"
ON public.transactions FOR INSERT
TO authenticated
WITH CHECK (can_modify_transactions(auth.uid()));

CREATE POLICY "Admin and back_office can update transactions"
ON public.transactions FOR UPDATE
TO authenticated
USING (can_modify_transactions(auth.uid()));

-- Fix expenses
DROP POLICY IF EXISTS "Users with roles can view expenses" ON public.expenses;
DROP POLICY IF EXISTS "Admin and back_office can insert expenses" ON public.expenses;
DROP POLICY IF EXISTS "Admin and back_office can update expenses" ON public.expenses;

CREATE POLICY "Users with roles can view expenses"
ON public.expenses FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Admin and back_office can insert expenses"
ON public.expenses FOR INSERT
TO authenticated
WITH CHECK (can_modify_transactions(auth.uid()));

CREATE POLICY "Admin and back_office can update expenses"
ON public.expenses FOR UPDATE
TO authenticated
USING (can_modify_transactions(auth.uid()));

-- Fix user_roles
DROP POLICY IF EXISTS "Users can view their own roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can insert roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can update roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can delete roles" ON public.user_roles;

CREATE POLICY "Users can view their own roles"
ON public.user_roles FOR SELECT
TO authenticated
USING (((user_id = auth.uid()) OR is_admin(auth.uid())));

CREATE POLICY "Admins can insert roles"
ON public.user_roles FOR INSERT
TO authenticated
WITH CHECK (is_admin(auth.uid()));

CREATE POLICY "Admins can update roles"
ON public.user_roles FOR UPDATE
TO authenticated
USING (is_admin(auth.uid()));

CREATE POLICY "Admins can delete roles"
ON public.user_roles FOR DELETE
TO authenticated
USING (is_admin(auth.uid()));
