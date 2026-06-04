# Fix: Reverse loan button missing on disbursed loans

## Root cause

`/loans/:id` uses the **application id**, but `fetchLoan` in `src/pages/LoanDetail.tsx` first does `loans.id = :id`. The loans table has its own primary key, so that misses and the fetcher falls back to `loan_applications`, returning `source: "application"` and `disbursed_at: null`. `AdminLoanActions` then hides the Reverse button because it requires `source === "loan"` and a truthy `disbursedAt`.

## Change (frontend only, single file)

`src/pages/LoanDetail.tsx` — update `fetchLoan(id)`:

1. Query `loan_applications` by `id` first, selecting `disbursed_loan_id` (and the other fields already used).
2. If `app.disbursed_loan_id` is set, fetch that row from `loans` and return the existing `source: "loan"` shape (unchanged fields, including `disbursed_at`, `status`, outstanding balances, etc.).
3. Otherwise, return the existing `source: "application"` shape from the application row.
4. Keep the current `loans.id = :id` lookup as a final fallback so any direct loan-id URLs still work.

No other files change. Behavior for non-disbursed applications, the LoanCard navigation, the Delete button, and the Reverse RPC call (which already passes the loan id) all stay the same — the dialog already receives `loanId` from `loan.id`, which will now correctly be the `loans.id` for disbursed loans.

## Verification

- Open `/loans/43d1746e-...` as admin → header shows "Reverse loan" button next to other actions; status badge shows "Active".
- Open an `applied`/`approved` application → no Reverse button, Delete button still shows.
- Reverse confirmation succeeds and the page re-renders with the "Reversed" banner.
