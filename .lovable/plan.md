## Goal

Add a "Repayment History" section on the Loan Detail page that lists every payment posted to the loan, and lets Admin / Back Office users manually add a historical repayment (e.g. a payment that was received before the system was in use, or one that was missed).

## Where it lives

`src/pages/LoanDetail.tsx` — a new card below the existing "Repayment Schedule" card. Only renders when `loan.source === "loan"` (i.e. the loan has been disbursed).

## What it shows

A table with these columns, newest first:

- **Date** — `transaction_date`
- **Amount** — `credit`, formatted KES
- **M-Pesa code** — parsed from `description` (looks for an alphanumeric ref like `SGH7K8L9MN`); falls back to `—`
- **Posted by** — full name from `profiles.full_name` joined on `posted_by` (falls back to "System" / `—`)
- **Reference** — short description / "Manual entry" badge for entries added via the new form
- Reversed payments (rows where `reversal_of IS NOT NULL` or matched by a reversal) are shown muted with a "Reversed" badge so the audit trail stays intact

Data source: `transactions` filtered by `loan_id = loan.id`, ordered by `transaction_date DESC`. Live updates via the existing Supabase realtime channel pattern already used in `LoanDetail.tsx`.

Footer row sums `credit` and shows "Total repaid: KES X" — should reconcile with the `Paid` figure already shown in Loan Summary.

## Manual entry (Admin + Back Office only)

A small **"Add repayment"** button on the section header opens a dialog with:

- **Date** — date picker, default today, cannot be in the future
- **Amount (KES)** — number, required, > 0 and ≤ total outstanding
- **M-Pesa / Reference code** — optional text
- **Note** — optional textarea (e.g. "Historical cash payment — pre-system")
- Auto-computed allocation preview using the same strict Penalty → Interest → Principal rule already in `PostTransactionDialog` (read-only display so the rule isn't bypassed)

On submit:

1. Insert a row into `transactions` with `loan_id`, `client_id`, `credit = amount`, `debit = 0`, `transaction_date`, `description = "Manual repayment — {code} {note}"`, `match_status = 'posted'`, `match_confidence = 1`, `match_reason = 'Manual historical entry'`, `posted_by = auth.uid()`, `posted_at = now()`, `allocation = { penalty, interest, principal, unallocated: 0 }`, `created_by = auth.uid()`.
2. Update `loans` row: decrement `outstanding_penalty/interest/principal` by the allocation; if all three reach zero, set `status = 'closed'`.
3. Invalidate the `loan-detail` and `repayment-history` queries; toast success.

Permission gate: button only renders when `currentUser.role` is `admin` or `back_office` — matches the existing `canModify` check already in the file.

## What it does NOT change

- No DB schema changes — `transactions` already has `posted_by`, `posted_at`, `allocation`, `reversal_of`, `loan_id`, `client_id`.
- No edits to the ledger immutability rule: manual entries are inserts, never updates/deletes. Mistakes are corrected via the existing reversal flow.
- No changes to `PostTransactionDialog`, `parse-payment-sms`, `Suspense`, or `Dashboard`.
- Field officers cannot see the "Add repayment" button (RBAC honored).

## Verification

1. Open a disbursed loan → new "Repayment History" card lists every posted transaction with date, amount, M-Pesa code (when present), posted-by name, and a running total matching the existing "Paid" figure.
2. As Admin, click "Add repayment", enter date + amount → row appears immediately, loan outstanding decreases, status flips to `closed` when fully repaid.
3. As Field Officer, the "Add repayment" button is hidden; the history is still visible (read-only).
4. Reversed payments render muted with a "Reversed" tag; totals exclude them.

## Files touched

- `src/pages/LoanDetail.tsx` — add Repayment History card + query
- `src/components/loans/AddManualRepaymentDialog.tsx` — new dialog component
