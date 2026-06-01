
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid;

-- Allow field officers to insert pending cash collections (their own only)
CREATE POLICY "Field officers can submit pending collections"
ON public.transactions
FOR INSERT
TO authenticated
WITH CHECK (
  has_role(auth.uid(), 'field_officer'::app_role)
  AND match_status = 'pending_approval'
  AND created_by = auth.uid()
  AND COALESCE(credit, 0) > 0
);

-- Field officers can view their own submissions (regardless of status)
-- The existing broad SELECT policy already lets them see, but make intent explicit.
CREATE POLICY "Field officers view own submissions"
ON public.transactions
FOR SELECT
TO authenticated
USING (
  created_by = auth.uid()
);
