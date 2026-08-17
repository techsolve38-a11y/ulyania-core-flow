# Prevent duplicate active loans per client

A client who already has an outstanding loan should not silently get another one. Instead the system warns clearly, and only an admin can proceed with a stated reason.

## Behaviour

1. **New application (Applications page)**
   - When a client is selected, check for any loan in `active` or `overdue` status with a remaining balance.
   - If found, show an inline warning: "This client still has an active loan (KES X outstanding, due <date>)."
   - Non-admins: submit button disabled while the warning is showing.
   - Admins: submit stays available but requires an override reason (min 10 chars) before submitting.

2. **Disbursement (Disburse Loan dialog)**
   - Same check runs when the dialog opens (this is the real money moment).
   - If the client has another outstanding loan, block confirm with the same message.
   - Admins see an override reason field; confirming records the reason on the loan.

3. **Loan detail / application list**
   - Approve and Disburse buttons show the warning badge when a duplicate exists, so it's visible before opening the dialog.

## Technical notes

- Outstanding = `status in ('active','overdue')` and `outstanding_principal + outstanding_interest + outstanding_penalty > 0`; reversed and closed loans are ignored.
- Add a shared hook `useClientOutstandingLoans(clientId)` querying `loans`, reused by Applications, ApplicationsList and DisburseLoanDialog.
- Add nullable columns to `loans`: `duplicate_override_reason text`, `duplicate_override_by uuid` — set only when an admin overrides.
- Server-side guard: a `BEFORE INSERT` trigger on `loans` raises an exception when the client already has an outstanding loan, unless `duplicate_override_reason` is present (≥10 chars) and the caller has the `admin` role. This makes the rule enforceable even outside the UI.
- No changes to penalty, allocation, or reversal logic.
