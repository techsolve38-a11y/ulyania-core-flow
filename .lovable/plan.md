# Plan: Prepare `transactions` table for Tuma payment reconciliation

## Scope

Schema-only change to the existing `public.transactions` ledger table. No new tables, no app/UI changes, no API keys, no changes to loan math, borrowers, or RLS policies. Existing rows must remain untouched.

## Verified current state (pre-plan reads)

`transactions` columns confirmed via `information_schema`:
`id (uuid, NOT NULL)`, `transaction_date (timestamptz, NOT NULL)`, `description (text)`, `debit (numeric, default 0)`, `credit (numeric, default 0)`, `running_balance (numeric, NOT NULL, default 0)`, `created_by (uuid)`, `updated_by (uuid)`, `created_at`, `updated_at`, `client_id (uuid)`, `loan_id (uuid)`, `match_status (text, NOT NULL, default 'unmatched')`, `match_confidence (numeric, default 0)`, `match_reason (text)`, `allocation (jsonb)`, `posted_at`, `posted_by`, `rejection_reason (text)`, `reviewed_at`, `reviewed_by`, `reversal_of (uuid)`.

Existing indexes: `transactions_pkey` (unique on `id`), `idx_transactions_client_id`, `idx_transactions_loan_id`, `idx_transactions_match_status`, `idx_transactions_reversal_of`.

Existing row counts: 2,466 total, 120 posted, 652 unmatched. Earliest 2024-04-23, latest 2026-08-19.

**None of the 8 requested fields exist yet**, so all 8 will be added. No existing column is renamed or retyped.

RLS is already enabled on `transactions` with 6 policies (admin/back_office insert/update/select, field-officer pending-collection insert, field-officer assigned-client select, field-officer own-submissions select). These are untouched.

## Migration (single `supabase--migration` call)

```sql
-- 1. Add reconciliation columns (all nullable, no defaults, existing rows untouched)
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS payment_provider text,
  ADD COLUMN IF NOT EXISTS provider_transaction_id text,
  ADD COLUMN IF NOT EXISTS provider_reference text,
  ADD COLUMN IF NOT EXISTS payment_phone text,
  ADD COLUMN IF NOT EXISTS payment_channel text,
  ADD COLUMN IF NOT EXISTS provider_status text,
  ADD COLUMN IF NOT EXISTS provider_payload jsonb,
  ADD COLUMN IF NOT EXISTS matched_at timestamptz;

-- 2. Lookup indexes for reconciliation/matching
CREATE INDEX IF NOT EXISTS idx_transactions_provider_transaction_id
  ON public.transactions (provider_transaction_id);

CREATE INDEX IF NOT EXISTS idx_transactions_provider_reference
  ON public.transactions (provider_reference);

CREATE INDEX IF NOT EXISTS idx_transactions_payment_provider
  ON public.transactions (payment_provider);

-- 3. Partial unique index: prevents duplicate Tuma transactions.
--    NULL provider_transaction_id (all existing/manual rows) is allowed multiple times.
CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_provider_transaction_id
  ON public.transactions (provider_transaction_id, payment_provider)
  WHERE provider_transaction_id IS NOT NULL;
```

Notes:
- No `GRANT` statements needed — adding columns to an existing table inherits the table-level grants already present (authenticated + service_role). No new public-schema table is created.
- No RLS policy changes — existing policies are not referenced or modified.
- The unique index is scoped to `(provider_transaction_id, payment_provider)` so the same external ID under different providers cannot collide, while allowing arbitrary NULLs for legacy/manual rows.
- `IF NOT EXISTS` on every statement makes the migration safely re-runnable.

## Post-migration verification (read-only queries)

1. Confirm 8 new columns exist with correct types/nullability.
2. Confirm 4 new indexes exist (`pg_indexes`).
3. Confirm the 6 RLS policies still exist and are unchanged.
4. Confirm existing row count unchanged (expect 2,466) and no existing row was modified (`max(updated_at)` unchanged, `count(*)` unchanged).
5. Spot-check: confirm all new columns are NULL for pre-existing rows.

## Out of scope (explicitly not doing)

- No Tuma API keys/credentials.
- No webhook/edge function.
- No auto-posting or allocation of Tuma payments.
- No changes to loan calc, borrowers, or balances.
- No new tables, no separate repayments table.
- No app/UI changes.
