
-- Enable trigram for fuzzy name matching
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Clients: add mpesa phone + indexes
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS mpesa_phone text;
CREATE INDEX IF NOT EXISTS idx_clients_phone ON public.clients (phone);
CREATE INDEX IF NOT EXISTS idx_clients_mpesa_phone ON public.clients (mpesa_phone);
CREATE INDEX IF NOT EXISTS idx_clients_name_trgm ON public.clients USING gin (name gin_trgm_ops);

-- Loans (active ledger of disbursed loans)
CREATE TABLE IF NOT EXISTS public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  client_code text NOT NULL,
  loan_application_id uuid,
  principal numeric NOT NULL DEFAULT 0,
  interest_amount numeric NOT NULL DEFAULT 0,
  processing_fee numeric NOT NULL DEFAULT 0,
  total_due numeric NOT NULL DEFAULT 0,
  outstanding_principal numeric NOT NULL DEFAULT 0,
  outstanding_interest numeric NOT NULL DEFAULT 0,
  outstanding_penalty numeric NOT NULL DEFAULT 0,
  disbursed_at timestamptz,
  due_date timestamptz,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.loans TO authenticated;
GRANT ALL ON public.loans TO service_role;

ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can view loans" ON public.loans
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin and back_office can insert loans" ON public.loans
  FOR INSERT TO authenticated WITH CHECK (public.can_modify_transactions(auth.uid()));
CREATE POLICY "Admin and back_office can update loans" ON public.loans
  FOR UPDATE TO authenticated USING (public.can_modify_transactions(auth.uid()));

CREATE INDEX IF NOT EXISTS idx_loans_client_id ON public.loans (client_id);
CREATE INDEX IF NOT EXISTS idx_loans_status ON public.loans (status);

CREATE TRIGGER update_loans_updated_at
  BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Transactions: add matching columns
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS client_id uuid,
  ADD COLUMN IF NOT EXISTS loan_id uuid,
  ADD COLUMN IF NOT EXISTS match_status text NOT NULL DEFAULT 'unmatched',
  ADD COLUMN IF NOT EXISTS match_confidence numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS match_reason text,
  ADD COLUMN IF NOT EXISTS allocation jsonb,
  ADD COLUMN IF NOT EXISTS posted_at timestamptz,
  ADD COLUMN IF NOT EXISTS posted_by uuid;

CREATE INDEX IF NOT EXISTS idx_transactions_match_status ON public.transactions (match_status);
CREATE INDEX IF NOT EXISTS idx_transactions_client_id ON public.transactions (client_id);
CREATE INDEX IF NOT EXISTS idx_transactions_loan_id ON public.transactions (loan_id);

-- Suspense notes / admin overrides
CREATE TABLE IF NOT EXISTS public.suspense_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL,
  note text,
  suggested_client_ids uuid[] DEFAULT '{}',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.suspense_notes TO authenticated;
GRANT ALL ON public.suspense_notes TO service_role;

ALTER TABLE public.suspense_notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can view suspense notes" ON public.suspense_notes
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin and back_office can insert suspense notes" ON public.suspense_notes
  FOR INSERT TO authenticated WITH CHECK (public.can_modify_transactions(auth.uid()));
CREATE POLICY "Admin and back_office can update suspense notes" ON public.suspense_notes
  FOR UPDATE TO authenticated USING (public.can_modify_transactions(auth.uid()));
