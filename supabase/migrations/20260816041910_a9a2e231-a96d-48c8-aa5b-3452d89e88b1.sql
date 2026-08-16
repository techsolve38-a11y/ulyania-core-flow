CREATE TABLE public.loan_products (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  interest_rate numeric NOT NULL DEFAULT 0,
  repayment_type text NOT NULL DEFAULT 'weekly',
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.loan_products TO authenticated;
GRANT ALL ON public.loan_products TO service_role;

ALTER TABLE public.loan_products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can view loan products"
ON public.loan_products FOR SELECT TO authenticated
USING (true);

CREATE POLICY "Admin and back_office can insert loan products"
ON public.loan_products FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(),'admin'::app_role) OR public.has_role(auth.uid(),'back_office'::app_role));

CREATE POLICY "Admin and back_office can update loan products"
ON public.loan_products FOR UPDATE TO authenticated
USING (public.has_role(auth.uid(),'admin'::app_role) OR public.has_role(auth.uid(),'back_office'::app_role))
WITH CHECK (public.has_role(auth.uid(),'admin'::app_role) OR public.has_role(auth.uid(),'back_office'::app_role));

CREATE POLICY "Admin and back_office can delete loan products"
ON public.loan_products FOR DELETE TO authenticated
USING (public.has_role(auth.uid(),'admin'::app_role) OR public.has_role(auth.uid(),'back_office'::app_role));

CREATE TRIGGER update_loan_products_updated_at
BEFORE UPDATE ON public.loan_products
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.app_settings (
  key text NOT NULL PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_settings TO authenticated;
GRANT ALL ON public.app_settings TO service_role;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can view app settings"
ON public.app_settings FOR SELECT TO authenticated
USING (true);

CREATE POLICY "Admin and back_office can insert app settings"
ON public.app_settings FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(),'admin'::app_role) OR public.has_role(auth.uid(),'back_office'::app_role));

CREATE POLICY "Admin and back_office can update app settings"
ON public.app_settings FOR UPDATE TO authenticated
USING (public.has_role(auth.uid(),'admin'::app_role) OR public.has_role(auth.uid(),'back_office'::app_role))
WITH CHECK (public.has_role(auth.uid(),'admin'::app_role) OR public.has_role(auth.uid(),'back_office'::app_role));

CREATE POLICY "Admin and back_office can delete app settings"
ON public.app_settings FOR DELETE TO authenticated
USING (public.has_role(auth.uid(),'admin'::app_role) OR public.has_role(auth.uid(),'back_office'::app_role));

CREATE TRIGGER update_app_settings_updated_at
BEFORE UPDATE ON public.app_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.loan_products (name, interest_rate, repayment_type, enabled, sort_order) VALUES
  ('MSME - 2 Weeks', 20, 'weekly', true, 1),
  ('MSME - 4 Weeks', 27, 'weekly', true, 2),
  ('MSME - 6 Weeks', 35, 'weekly', true, 3),
  ('Salary Loan', 25, 'payroll', true, 4);

INSERT INTO public.app_settings (key, value) VALUES
  ('organization', '{"name":"Ulyania Investments Ltd","location":"Nairobi, Kenya"}'::jsonb),
  ('fees', '{"newClientFee":200,"repeatClientFee":200,"penaltyRate":20,"penaltyCap":75}'::jsonb),
  ('sms_templates', '[{"label":"Loan approval","template":"Dear {client_name}, your loan of KES {loan_amount} has been approved."},{"label":"Loan disbursement","template":"Dear {client_name}, KES {loan_amount} has been sent to your M-Pesa."},{"label":"Repayment reminder","template":"Dear {client_name}, your repayment of KES {balance} is due on {due_date}."},{"label":"Missed repayment","template":"Dear {client_name}, we noticed you missed your repayment. Please pay KES {balance} asap."},{"label":"Loan overdue","template":"Dear {client_name}, your loan is overdue. Outstanding: KES {balance}. Contact us immediately."},{"label":"Restructuring approval","template":"Dear {client_name}, your loan restructuring request has been approved."},{"label":"Loan closure","template":"Dear {client_name}, congratulations! Your loan has been fully repaid. Thank you!"}]'::jsonb),
  ('sms_toggles', '[{"label":"Loan approval","enabled":true},{"label":"Loan disbursement","enabled":true},{"label":"Repayment reminder (1 day before)","enabled":true},{"label":"Missed repayment","enabled":true},{"label":"Loan overdue","enabled":true},{"label":"Restructuring approval","enabled":true},{"label":"Loan closure","enabled":true}]'::jsonb);