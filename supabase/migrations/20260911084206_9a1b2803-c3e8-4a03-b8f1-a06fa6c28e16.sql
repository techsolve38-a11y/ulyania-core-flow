ALTER FUNCTION public.disburse_approved_loan(uuid, timestamptz, timestamptz, text) SECURITY INVOKER;
ALTER FUNCTION public.post_existing_payment(uuid, uuid, uuid) SECURITY INVOKER;
ALTER FUNCTION public.record_manual_payment(uuid, numeric, timestamptz, text, text, jsonb) SECURITY INVOKER;