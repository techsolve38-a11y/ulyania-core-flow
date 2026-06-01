## Goal
Enforce the 75%-of-interest penalty cap already shown in Settings, so the daily KES 20 overdue charge can never push `outstanding_penalty` above 75% of the loan's original `interest_amount`.

## What will change
- **Database function** `apply_overdue_penalties()` will be replaced with a version that:
  1. Computes `max_penalty = interest_amount * 0.75` for each overdue loan.
  2. Computes `remaining_cap = max_penalty - outstanding_penalty`.
  3. Calculates the raw daily penalty (`days_to_charge * 20`).
  4. Charges only `LEAST(raw_penalty, remaining_cap)` — if `remaining_cap <= 0`, charges 0.
  5. Still flips `status` to `'overdue'` even when the cap is reached, so the loan remains flagged.

## Files
- `supabase/migrations/YYYY_...sql` — single migration that replaces `apply_overdue_penalties`.

## No frontend changes required
- Settings already displays `penaltyCap: 75`.
- LoanDetail already shows `outstanding_penalty` live.
- Dashboard already refreshes on loan updates.

## Rollback
The previous function body is included in the migration as a comment for reference.