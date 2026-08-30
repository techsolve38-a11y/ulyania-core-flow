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