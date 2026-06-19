## Problem

On the loan detail page, the repayment schedule for any disbursed loan always shows **4 weekly installments**, even when the original application was a 6-week (or 2-week) MSME loan.

## Root cause

`src/pages/LoanDetail.tsx` builds the schedule from `loan.duration_weeks` (line 278), falling back to `4` if null.

When the loan is disbursed, the page reads from the `loans` table — but that table does **not** store `loan_type` or `duration_weeks`. In `toLoanView` (lines 72, 76) both fields are hardcoded to `null`, so the schedule always falls back to 4 weeks and the loan-type chip never shows.

Only the un-disbursed application path correctly carries `duration_weeks` through (line 115).

## Fix

In `fetchLoan` (`src/pages/LoanDetail.tsx`), when a disbursed loan is returned, also pull `loan_type` and `duration_weeks` from the originating `loan_applications` row (via `loan_application_id`) and pass them into `toLoanView`.

Concretely:
1. Change `toLoanView` to accept an optional `app` param and copy `loan_type` / `duration_weeks` from it.
2. In both places that call `toLoanView` (the app→loan lookup, and the direct loans.id fallback at line 122+), fetch the parent application (already available in the first branch as `app`; in the fallback branch, query `loan_applications` by `disbursed_loan_id = loan.id`) and pass it in.

No DB schema change is needed — `loan_applications.duration_weeks` already exists and is set at application time.

## Verification

After the change, open a 6-week MSME loan that has been disbursed and confirm the "Repayment schedule" section shows **6 weekly installments** of `total_due / 6`, and the loan-type chip renders.