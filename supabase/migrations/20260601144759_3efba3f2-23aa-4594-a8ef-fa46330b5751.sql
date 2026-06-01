
-- expenses: restrict SELECT to admin/back_office
DROP POLICY IF EXISTS "Users with roles can view expenses" ON public.expenses;
CREATE POLICY "Admin and back_office can view expenses"
ON public.expenses FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.has_role(auth.uid(), 'back_office')
);

-- transactions: replace overly broad SELECT with role-scoped policies
DROP POLICY IF EXISTS "Users with roles can view transactions" ON public.transactions;

CREATE POLICY "Admin and back_office can view transactions"
ON public.transactions FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.has_role(auth.uid(), 'back_office')
);

CREATE POLICY "Field officers view assigned client transactions"
ON public.transactions FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'field_officer')
  AND client_id IS NOT NULL
  AND public.is_assigned_officer(auth.uid(), client_id)
);

-- suspense_notes: restrict SELECT to admin/back_office
DROP POLICY IF EXISTS "Authenticated can view suspense notes" ON public.suspense_notes;
CREATE POLICY "Admin and back_office can view suspense notes"
ON public.suspense_notes FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.has_role(auth.uid(), 'back_office')
);
