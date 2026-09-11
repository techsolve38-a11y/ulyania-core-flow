# Frontend–backend communication audit and repair

## Confirmed audit findings

The hosted backend itself is healthy. The audit found these application-level connection problems:

1. **Payment requests are blocked**
   - Tuma authentication sends an unsupported `apiKey` field as well as `api_key`, and Tuma rejects the request before an M-Pesa prompt is sent.

2. **Several screens use relationships that do not exist in the database**
   - `transactions` has no declared client or loan relationship, and `loans` has no declared client/application relationship.
   - My Collections, Request Payment history, Transaction Review, and Recent Activity request client names through those missing relationships. This can make lists appear empty or silently omit activity.
   - Payment Reconciliation already avoids this problem by loading transactions and clients separately.

3. **Financial workflows can partially complete**
   - Loan disbursement creates the loan, changes the application, then writes the ledger entry separately; the ledger error is currently ignored.
   - Manual repayment writes a posted transaction before updating the loan and does not update `total_due`.
   - Suspense posting updates the loan before updating the transaction.
   - Tuma approval uses two separate updates with a best-effort rollback, so simultaneous approvals or a failed rollback could produce inconsistent balances.

4. **Dashboard collection figures include unapproved money**
   - Dashboard and repayment schedule totals count both `matched` and `posted` transactions even though only `posted` payments should affect balances.
   - Collections Overview does not filter payment status at all.
   - Recent Activity also displays every credit as a received repayment, including unapproved transactions.

5. **Some failures are hidden from users**
   - Several client, loan, profile, dashboard, report, and picker reads discard backend errors and show empty data instead.
   - Reconciliation count errors and officer-name lookup errors are also ignored.

6. **Status names are inconsistent**
   - Imported payments use `auto_matched` and `suspense`, while the newer reconciliation flow uses `matched` and `unmatched`. Separate pages therefore show different slices of the same payment queue.

7. **Two visible sections are not connected**
   - The Ledger page is populated with fixed sample entries rather than saved transactions.
   - The SMS Delivery Log report is a placeholder that always returns no data.

8. **One dashboard action does not refresh its surrounding data**
   - Recording a cash collection from the Dashboard does not request a dashboard refresh after submission, so the saved item may not appear until a later live event or reload.

## Repair plan

### 1. Create a persistent communication audit
- Add a concise audit register listing every page, its backend dependency, current status, verification result, and any remaining blocker.
- Keep confirmed defects separate from unverified risks.

### 2. Repair payment requests
- Send only Tuma’s accepted authentication fields: `email` and `api_key`.
- Deploy and test the function without creating a real charge first.
- Keep successful requests at `pending_approval`; no balance changes before back-office approval.

### 3. Remove fragile relationship queries
- Load base records first, fetch referenced clients/profiles separately, and merge them by ID on My Collections, Request Payment history, Transaction Review, and Recent Activity.
- Show visible load failures instead of false empty states.
- Do not add database relationships until existing historical data and delete behavior have been checked for compatibility.

### 4. Make financial writes atomic
- Move disbursement, manual repayment, suspense posting, and approval into database transactions exposed through narrowly scoped functions.
- Validate staff roles, current status, selected client/loan ownership, positive amounts, and outstanding balances inside each operation.
- Update the loan, application, transaction, `total_due`, allocation, and audit fields together or not at all.
- Prevent duplicate or simultaneous posting of the same payment.
- Preserve allocation order: Penalty → Interest → Principal.

### 5. Align payment statuses and reporting
- Define one shared lifecycle for imported, cash, Tuma, and pasted payments.
- Update review tabs to include legacy queue statuses during transition.
- Count only `posted` repayments in dashboard, schedules, collections summaries, reports, and recent activity.
- Keep `pending_approval`, suggested matches, unmatched items, rejected items, disbursements, and reversals visually and financially distinct.

### 6. Add consistent error handling
- Check every backend response used by the main pages and dialogs.
- Display actionable errors and retry controls where data cannot load.
- Prevent success messages when any required write fails.

### 7. Connect or clearly label incomplete sections
- Replace the Ledger sample rows and totals with real posted ledger transactions, while preserving reversal entries and role restrictions.
- Keep the SMS Delivery Log visibly marked unavailable until an SMS event source exists; do not present it as a working export.
- Refresh relevant dashboard queries immediately after recording a cash collection.

### 8. Verify role-by-role
- Test admin, back-office, and field-officer access across clients, applications, loans, collections, reconciliation, reports, settings, and payment requests.
- Verify create, approve, reject, disburse, repay, reverse, import, assign, upload, and refresh behavior.
- Confirm live updates and browser refreshes show the same saved state.
- Re-run function tests, production build checks, and focused browser flows; update the audit register with pass/fail evidence.

## Scope and safeguards
- No automatic payment posting.
- No manual deletion or editing of posted ledger entries.
- No role broadening beyond existing business rules.
- No real M-Pesa prompt during automated verification; a final live request will require an intentional staff action.
