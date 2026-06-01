
# Approve & Disburse from Loan Detail

Right now Loan Detail can only **view** an application and "Record Payment" once a loan exists. There's no way to approve, reject, or disburse — and no code path anywhere creates a `loans` row from an approved application. This plan closes both gaps.

## What you'll see

On a Loan Detail page whose `source = "application"`:

- **status = applied** → big "Approve" (primary) and "Reject" (destructive) buttons in the Actions card. Record Payment stays disabled.
- **status = approved** → "Disburse Loan" primary button replaces them. Opens a small confirmation showing principal, fees, total due, and a date picker for the due date (defaults to today + product duration). Confirming creates the `loans` row, marks the application `active`, and the page reloads showing the live loan with outstanding balances.
- **status = rejected** → read-only banner "Application rejected" + reason if captured.

On a Loan Detail page whose `source = "loan"` (already disbursed): unchanged.

RBAC: all three buttons hidden for field officers (uses existing `can_modify_transactions`-style check via `useCurrentUser`). Field officers see a muted "Awaiting back-office approval" line.

## Technical changes

### 1. New action: Approve
- Mutation: `UPDATE loan_applications SET status='approved' WHERE id=:id`.
- Invalidate `["loan-detail", id]` and `["loan-applications"]`.

### 2. New action: Reject
- Confirm dialog with optional reason `Textarea`.
- Mutation: `UPDATE loan_applications SET status='rejected'` (reason stored in a new nullable `rejection_reason text` column on `loan_applications` — small migration).

### 3. New action: Disburse (the missing piece)
- Confirmation dialog: shows principal / interest / fee / total due (read-only from the application), editable **Disbursement date** (defaults to now) and **Due date** (defaults to now + `duration_weeks * 7` days).
- On confirm, in a single Supabase call sequence:
  1. `INSERT INTO loans` with `client_id`, `client_code`, `loan_application_id = app.id`, `principal`, `interest_amount`, `processing_fee`, `total_due`, `outstanding_principal = principal`, `outstanding_interest = interest_amount`, `outstanding_penalty = 0`, `disbursed_at`, `due_date`, `status = 'active'`.
  2. `UPDATE loan_applications SET status='active'` for the same id.
  3. Optionally `INSERT INTO transactions` a `debit` entry tagged `match_status='posted'` describing "Disbursement of KES X to client" so it appears in the ledger (keeps double-entry honesty).
- After success, `navigate(/loans/<new loan id>)` so the user lands on the live loan view with payments enabled.

### 4. Loan Detail data fetch
- `fetchLoan` already falls back to `loan_applications`. Extend the returned shape with `duration_weeks` so the disburse dialog can compute the default due date.

### 5. Migration
```sql
ALTER TABLE public.loan_applications
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid,
  ADD COLUMN IF NOT EXISTS disbursed_loan_id uuid;
```
No new tables, no RLS changes (existing policies already allow authenticated update; back-office gating is enforced in the UI via role check, matching the existing pattern on this table).

### 6. Files touched
- `src/pages/LoanDetail.tsx` — add Approve / Reject / Disburse actions card section, role gating, the disburse confirmation dialog.
- `src/components/loans/DisburseLoanDialog.tsx` *(new)* — encapsulates the disburse confirmation + insert logic.
- One migration as above.

## Out of scope

- SMS notification to client on approval / disbursement (covered by existing SMS templates feature, can be wired in a follow-up).
- Multi-step approval workflow (single back-office click is enough for now).
- Editing application terms during approval (must reject and re-apply).

Approve this and I'll build it.
