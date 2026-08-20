# Dashboard: Due Today + Weekly Collection Schedule

Add two dashboard sections so staff can see who owes money today and across the current week.

## Due Today

A card listing clients with a repayment falling on today's date.

- Back office / admin: all clients.
- Field officers: only clients assigned to them (already enforced by existing data access rules).
- Each row shows client name and code, loan type, the installment amount expected today, total outstanding, and days overdue if the date has already passed.
- Tapping a row opens the client's loan detail page.
- Empty state: "No repayments due today".

## This Week's Schedule

A card showing Monday–Sunday of the current week.

- One row per day with: number of clients due, total expected that day, total already collected that day, and the remaining balance for the day.
- Today's row is highlighted.
- A week summary line at the top: total expected this week, collected so far, and remaining.
- Expanding a day reveals the client rows for that day.

## How due dates are derived

Loans store a single final `due_date`, a `disbursed_at` date, and the application's `duration_weeks`. Weekly installments are already computed on the loan detail page as `total_due / weeks` on dates `disbursed_at + n weeks`. The dashboard will reuse that same rule:

- MSME / weekly loans: installments every 7 days from disbursement until `duration_weeks` is reached.
- Salary loans (single repayment): one due entry on the loan's `due_date`.
- Only loans with status `active` or `overdue` and a remaining balance are included.

Collected amounts per day come from posted/matched credit transactions on that date.

## Technical notes

- New hook `src/hooks/useDueSchedule.ts` — fetches active/overdue loans joined with client name and the application's `duration_weeks` and `loan_type`, plus the week's transactions; expands each loan into installment dates and buckets them by day. Field-officer scoping comes free from existing row-level rules, so no query branching by role is needed.
- New components `src/components/dashboard/DueToday.tsx` and `src/components/dashboard/WeeklySchedule.tsx`, rendered in `src/pages/Dashboard.tsx` above the existing charts.
- Reuses the existing realtime invalidation on the `dashboard` query key, so recording a payment refreshes both cards.
- No schema or business-logic changes; presentation only.
