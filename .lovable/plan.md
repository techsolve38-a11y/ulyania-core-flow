# Loan Reversal / Offset Entry

Allow `admin` and `back_office` users to reverse a disbursed loan by posting offsetting transactions (instead of deleting it). Preserves Ledger Truth — original rows stay, reversal rows cancel them out. Reversed loans are hidden from active lists.

## Decisions captured

- **Refund behavior:** If the client paid anything, the reversal posts a cash-out refund equal to total repayments received. Net client position returns to zero.
- **Permissions:** `admin` and `back_office` can execute reversals end-to-end. `field_officer` cannot.
- **Visibility:** Reversed loans are hidden from all loan lists (Loans page, dashboard counts, PAR) by default. A separate "Reversed" tab on `/loans` shows them for audit.

## UX

1. **LoanDetail header** (admins + back_office only): new **"Reverse loan"** button next to existing actions. Hidden for field officers and clients.
2. Clicking opens a dialog showing:
   - Original disbursement amount
   - Total repayments received so far (principal + interest + penalty splits)
   - Total refund to be issued to client
   - Required **Reason** textarea (min 10 chars)
   - Confirm button
3. On confirm → calls `reverse_loan` RPC. Toast "Loan reversed", invalidate queries, stay on detail page (loan now shows a "Reversed" badge).
4. **Loans list** (`/loans`): add a 6th tab **"Reversed"** with its own count. All other tabs (All, Active, Overdue, Pending, Closed) exclude reversed loans.
5. **LoanCard / LoanDetail** show a muted gray **"Reversed"** `LoanStatusBadge` when status = `reversed`.
6. **Dashboard** PAR / portfolio metrics exclude reversed loans.

## Backend changes (single migration)

1. Add `'reversed'` value to the loan status check / enum used by `loans.status` and `loan_applications.status` (whichever currently constrains it — verify in migration with `ALTER TYPE ... ADD VALUE` if enum, else update CHECK).
2. Add columns to `public.loans`:
   - `reversed_at timestamptz`
   - `reversed_by uuid references auth.users(id)`
   - `reversal_reason text`
3. Create `SECURITY DEFINER` function `public.reverse_loan(_loan_id uuid, _reason text)`:
   - Guard: `has_role(auth.uid(),'admin') OR has_role(auth.uid(),'back_office')` — else raise.
   - Guard: loan exists, `disbursed_at IS NOT NULL`, `status <> 'reversed'`, `_reason` length ≥ 10.
   - Sum all existing `transactions` for the loan grouped by type (disbursement, repayment principal/interest/penalty).
   - Insert offsetting `transactions` rows with `type = 'reversal_*'` and negated amounts, tagged `reversal_of` pointing at original (add nullable `reversal_of uuid` column to `transactions` in same migration).
   - If repayments_total > 0, insert a `'refund'` transaction (cash-out) for that amount.
   - Update `loans`: zero out `outstanding_principal/interest/penalty`, `total_due = 0`, `status = 'reversed'`, set `reversed_at/by/reason`.
   - Update paired `loan_applications.status = 'reversed'`.
   - Return loan id.
4. `GRANT EXECUTE ON FUNCTION public.reverse_loan(uuid,text) TO authenticated`.
5. RLS: no new policies needed — function is SECURITY DEFINER and enforces its own role check.

## Frontend changes

- `src/components/loans/ReverseLoanDialog.tsx` (new): dialog with refund preview + reason input, calls `supabase.rpc('reverse_loan', { _loan_id, _reason })`.
- `src/pages/LoanDetail.tsx`: render `ReverseLoanDialog` trigger when `user?.role` ∈ {`admin`,`back_office`} and loan is disbursed and not already reversed. Show "Reversed" banner with reason + actor + date when status = `reversed`.
- `src/pages/Loans.tsx`:
  - Add `"reversed"` tab + count.
  - Default filter excludes `status = 'reversed'` from All/Active/Overdue/Pending/Closed.
- `src/components/loans/LoanStatusBadge.tsx`: add `reversed` variant (muted gray, "Reversed" label).
- `src/components/dashboard/LoanStatusChart.tsx` and any PAR metric queries: add `.neq('status','reversed')`.
- React Query: invalidate `["loans"]`, `["loan", id]`, `["dashboard", ...]` on success.

## Out of scope

- Editing/undoing a reversal (reversals are themselves immutable — would require a second reversal).
- Partial refunds or custom refund amounts.
- Per-transaction reversal (always reverses the entire loan).
- Audit-log UI beyond the reason/actor/date banner on the loan.
- SMS notification to client on refund (can be added later if desired).

## Safety / Ledger Truth

- Zero deletes of existing rows. All effects are new offsetting transactions.
- Original disbursement and repayment transactions remain queryable for audit.
- `reversal_of` link makes it trivial to render the audit trail later.
