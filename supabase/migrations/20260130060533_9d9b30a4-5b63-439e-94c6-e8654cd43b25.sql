-- Create clients table
CREATE TABLE public.clients (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  client_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  location TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'active', 'trusted', 'loyal', 'delinquent', 'blocked')),
  id_number TEXT,
  email TEXT,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create expenses table
CREATE TABLE public.expenses (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  expense_date TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC NOT NULL CHECK (amount > 0),
  payment_method TEXT DEFAULT 'cash',
  receipt_number TEXT,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- Clients RLS policies
CREATE POLICY "Users with roles can view clients"
ON public.clients FOR SELECT
USING (can_view_transactions(auth.uid()));

CREATE POLICY "Admin and back_office can insert clients"
ON public.clients FOR INSERT
WITH CHECK (can_modify_transactions(auth.uid()));

CREATE POLICY "Admin and back_office can update clients"
ON public.clients FOR UPDATE
USING (can_modify_transactions(auth.uid()));

-- Expenses RLS policies
CREATE POLICY "Users with roles can view expenses"
ON public.expenses FOR SELECT
USING (can_view_transactions(auth.uid()));

CREATE POLICY "Admin and back_office can insert expenses"
ON public.expenses FOR INSERT
WITH CHECK (can_modify_transactions(auth.uid()));

CREATE POLICY "Admin and back_office can update expenses"
ON public.expenses FOR UPDATE
USING (can_modify_transactions(auth.uid()));

-- Triggers for updated_at
CREATE TRIGGER update_clients_updated_at
BEFORE UPDATE ON public.clients
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_expenses_updated_at
BEFORE UPDATE ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Create sequence for client codes
CREATE SEQUENCE IF NOT EXISTS client_code_seq START 1;

-- Function to generate client code
CREATE OR REPLACE FUNCTION public.generate_client_code()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.client_code IS NULL OR NEW.client_code = '' THEN
    NEW.client_code := 'C-' || TO_CHAR(NOW(), 'YYYY') || '-' || LPAD(nextval('client_code_seq')::TEXT, 4, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER generate_client_code_trigger
BEFORE INSERT ON public.clients
FOR EACH ROW EXECUTE FUNCTION public.generate_client_code();