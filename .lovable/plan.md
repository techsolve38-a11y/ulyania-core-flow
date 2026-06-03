## Goal

Add a **Delete** action visible only to **admin** users on the Loans list, that hard-deletes a loan only when it has had **no activity** (not disbursed, no transactions, no ledger entries).

## Scope clarification

The `Loans` page currently lists rows from `loan_applications` (each application represents the loan record users see). The same loan may also have a paired row in the `loans` table once disbursed. The delete will target whichever record(s) the row represents, gated by safety checks. The Settings page is unrelated to this change — work happens on `/loans` and `/loans/:id`.

## UX

1. On each `LoanCard` (and on the `LoanDetail` page header), show a small red **Delete** icon button — **only when the current user has the `admin` role**. Hidden for everyone else.
2. Clicking it opens a `<AlertDialog>` confirmation: "Permanently delete this loan? This cannot be undone."
3. If the loan has any activity, the dialog instead shows a disabled state with an explanation: "This loan has activity (disbursed / has payments / has ledger entries) and cannot be deleted. Use a reversal/offset instead."
4. On success: toast "Loan deleted", invalidate the loans/applications queries, and (from detail page) navigate back to `/loans`.

## Safety checks (enforced in both DB and UI)

A loan is deletable only if **ALL** are true:
- `loans` row (if exists) has `disbursed_at IS NULL` AND `status IN ('applied','approved','pending','cancelled','rejected')`
- No rows in `transactions` reference its `loan_id` or its `loan_application_id`
- No rows in `ledger_entries` (if such table exists) reference it
- No matched suspense allocations

## Backend changes (single migration)

1. Add **DELETE RLS policies** (admin-only) on:
   - `public.loan_applications`
   - `public.loans`
   Using `has_role(auth.uid(), 'admin')`.
2. Add a `SECURITY DEFINER` function `public.admin_delete_loan(_application_id uuid)` that:
   - Verifies caller is admin (`has_role(auth.uid(),'admin')`), else raises.
   - Verifies no activity per the rules above, else raises a descriptive error.
   - Deletes the `loans` row (if any) and the `loan_applications` row in one transaction.
   - Returns the deleted application id.
3. `GRANT EXECUTE` on the function to `authenticated`.

This guarantees deletion safety even if the UI is bypassed.

## Frontend changes

- `src/hooks/useCurrentUser.ts` (or equivalent): ensure it exposes `isAdmin`. Add a quick role check if missing.
- `src/components/loans/LoanCard.tsx`: accept an optional `onDelete` (or render an internal `DeleteLoanButton`) shown only when `isAdmin`. Stops link navigation on click. Uses `AlertDialog` + calls `supabase.rpc('admin_delete_loan', { _application_id })`.
- `src/pages/LoanDetail.tsx`: add the same delete button in the header for admins; on success navigate to `/loans`.
- New small component: `src/components/loans/DeleteLoanButton.tsx` to keep logic in one place.
- React Query: invalidate `["loans"]` and any `["loan", id]` keys on success.

## Out of scope

- Soft-delete / cancellation flow (not requested).
- Bulk delete.
- Reversal/offset entry creation for already-active loans (still forbidden by Ledger Truth rule).
- Audit-log table for deletes (can be added later if desired).

## Risk note

Per project memory: ledger and transactional records are immutable. This plan stays compatible with that rule by **refusing deletion** for any loan that has touched the ledger or had any payment activity.
