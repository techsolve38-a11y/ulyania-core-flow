## Problem

Two independent bugs are stopping the dashboard from updating:

1. **Realtime is not enabled** for `loans`, `transactions`, `loan_applications`, or `clients`. The dashboard subscribes to live changes on those tables, but the database publication `supabase_realtime` currently contains **zero tables**, so the subscription never fires and metrics never auto-refresh after you record a payment or disburse a loan.

2. **"Collected" metrics filter on the wrong status.** `Dashboard.tsx` counts a payment only when `match_status = 'matched'`. But:
   - Field-recorded cash collections are inserted as `pending_approval`.
   - Back-office approvals (`PostTransactionDialog`) save them as `posted`.
   - `matched` only comes from the bank-statement auto-matcher.

   So manually recorded/approved payments never show in **Collected (30d)** or **Collected Today**, even after a hard refresh.

Disbursements show up in `Today's Summary → Disbursed` correctly on a hard refresh (the query reads `loans.disbursed_at`), but without Realtime they don't appear until you reload.

## Fix

**Migration**

Add the four tables to the Realtime publication and set `REPLICA IDENTITY FULL` so updates carry old/new rows:

```sql
ALTER TABLE public.loans REPLICA IDENTITY FULL;
ALTER TABLE public.transactions REPLICA IDENTITY FULL;
ALTER TABLE public.loan_applications REPLICA IDENTITY FULL;
ALTER TABLE public.clients REPLICA IDENTITY FULL;

ALTER PUBLICATION supabase_realtime ADD TABLE public.loans;
ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.loan_applications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.clients;
```

**`src/pages/Dashboard.tsx`**

- In the `metrics` query, treat both `posted` and `matched` credits as collections (exclude `pending_approval` and `rejected`):
  - `txMonthRes`: change `.eq("match_status", "matched")` → `.in("match_status", ["matched", "posted"])`.
  - `collectedToday`: change the in-memory filter from `t.match_status === "matched"` → `["matched","posted"].includes(t.match_status)`.
- Also exclude reversed loans from `activePortfolio` aggregation (defensive — already filtered by status).

No other files change. After this:
- Disbursing a loan triggers Realtime → dashboard re-queries → `Disbursed Today` and `Active Portfolio` update immediately.
- A back-office "Post" on a cash collection flips `match_status` to `posted` → counted in Collected (30d) and Collected Today, and Realtime refreshes the cards.
- Field-officer submissions stay in `pending_approval` and intentionally do NOT inflate collections until approved (preserves ledger truth).

## Note on pending collections

Field-recorded cash that hasn't been approved yet still won't appear in "Collected" — that's by design per the ledger-truth rule. If you'd like a separate **"Pending approval (KES X)"** tile on the dashboard so officers can see their submissions are queued, say the word and I'll add it.
