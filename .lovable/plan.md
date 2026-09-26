# Overpayment on final installment: fee first, then client credit

## What happens today
When a payment is more than what the loan still owes, the loan closes and the extra is left unapplied (flagged for manual handling).

## New behaviour
When a payment clears a loan and leaves money over:

1. **Processing fee** — the excess first pays the processing fee for the client's next loan (the configured fee for their loan type, e.g. KES 200/500). This is recorded as a fee income entry.
2. **Client credit** — anything left after the fee is stored as a credit balance on the client.
3. **Used on next loan** — when the client's next loan is approved and disbursed, the stored credit is applied automatically to that loan (penalty → interest → principal), and the credit balance drops to zero.

Example: client owes KES 1,000 on the last week and pays KES 2,000.
- KES 1,000 closes the loan
- KES 500 taken as processing fee
- KES 500 stored as credit, applied to the next loan when disbursed

## What you will see
- Approval screens (Reconciliation, paste payment, manual repayment) preview the split: loan / processing fee / credit held, instead of "overpayment will not be applied".
- Client page shows "Credit held: KES X".
- Disbursing a loan for a client with credit shows "KES X credit will be applied".
- Every step is a separate ledger entry — nothing is edited or deleted.

## Technical details
- New `client_credits` ledger table (client_id, amount +/-, source transaction/loan, reason) with grants + RLS (admin/back office write, staff read); balance = sum.
- Update `post_existing_payment` and `record_manual_payment`: when loan closes with unallocated > 0, post a fee transaction (amount = min(excess, fee setting from `app_settings` for that product)) and insert remaining into `client_credits`. Replaces the suspense-note overpayment path.
- Update `disburse_approved_loan`: after creating the loan, apply credit balance with the standard allocation, insert a posted credit transaction and a negative `client_credits` row.
- Overpayment on a non-final payment (loan still open) is impossible by allocation; unchanged.
- Frontend: update allocation previews in `Reconciliation.tsx`, `PastePaymentDialog`, `AddManualRepaymentDialog`; credit badge on `ClientDetail`; note in `DisburseLoanDialog`.
- Verify with a test payment that closes a loan with excess, then a disbursement consuming the credit.

## Assumption to confirm
"Processing fee" means the fee for the client's **next** loan (taken in advance). If you meant something else, say so before approving.
