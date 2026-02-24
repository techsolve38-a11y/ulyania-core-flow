
-- Create loan_applications table
CREATE TABLE public.loan_applications (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  client_id UUID REFERENCES public.clients(id) NOT NULL,
  client_code TEXT NOT NULL,
  loan_type TEXT NOT NULL,
  principal NUMERIC NOT NULL,
  interest_rate NUMERIC NOT NULL,
  interest_amount NUMERIC NOT NULL,
  processing_fee NUMERIC NOT NULL,
  total_due NUMERIC NOT NULL,
  duration_weeks INTEGER NOT NULL,
  purpose TEXT,
  status TEXT NOT NULL DEFAULT 'applied',
  documents JSONB DEFAULT '{}',
  created_by TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.loan_applications ENABLE ROW LEVEL SECURITY;

-- Allow all authenticated users to read
CREATE POLICY "Authenticated users can view loan applications"
ON public.loan_applications FOR SELECT
TO authenticated
USING (true);

-- Allow all authenticated users to insert
CREATE POLICY "Authenticated users can create loan applications"
ON public.loan_applications FOR INSERT
TO authenticated
WITH CHECK (true);

-- Allow all authenticated users to update
CREATE POLICY "Authenticated users can update loan applications"
ON public.loan_applications FOR UPDATE
TO authenticated
USING (true);

-- Trigger for updated_at
CREATE TRIGGER update_loan_applications_updated_at
BEFORE UPDATE ON public.loan_applications
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();
