-- A blocked client stays blocked until unblocked through set_client_blocked;
-- the per-client outstanding total is rounded to cents.
CREATE OR REPLACE FUNCTION public.set_client_status_from_loans()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'blocked' AND NEW.status IS DISTINCT FROM 'blocked'
     AND current_setting('app.unblocking', true) IS DISTINCT FROM 'on' THEN
    NEW.status := 'blocked';
  END IF;
  IF NEW.status = 'blocked' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'blocked' THEN
      NEW.blocked_at := COALESCE(NEW.blocked_at, now());
      NEW.blocked_by := COALESCE(NEW.blocked_by, auth.uid());
    END IF;
    RETURN NEW;
  END IF;
  NEW.blocked_reason := NULL; NEW.blocked_by := NULL; NEW.blocked_at := NULL;
  NEW.status := public.compute_client_status(NEW.id, NEW.status);
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.set_client_blocked(_client_id uuid, _blocked boolean, _reason text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_status text;
BEGIN
  IF NOT public.can_modify_transactions(auth.uid()) THEN
    RAISE EXCEPTION 'Only admin or back office can block or unblock a client';
  END IF;
  IF _blocked AND length(trim(COALESCE(_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'Give a reason for blocking this client';
  END IF;
  IF _blocked THEN
    UPDATE public.clients SET status = 'blocked', blocked_reason = trim(_reason), blocked_by = auth.uid(), blocked_at = now()
     WHERE id = _client_id RETURNING status INTO v_status;
  ELSE
    PERFORM set_config('app.unblocking', 'on', true);
    UPDATE public.clients SET status = 'new' -- trigger replaces this with the computed status
     WHERE id = _client_id RETURNING status INTO v_status;
    PERFORM set_config('app.unblocking', 'off', true);
  END IF;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Client not found'; END IF;
  RETURN v_status;
END; $$;

CREATE OR REPLACE VIEW public.client_loan_summary WITH (security_invoker = on) AS
SELECT
  c.id AS client_id,
  COUNT(l.id) FILTER (WHERE l.status <> 'reversed')                 AS total_loans,
  COUNT(l.id) FILTER (WHERE l.status IN ('active', 'overdue'))      AS active_loans,
  COUNT(l.id) FILTER (WHERE l.status = 'overdue')                   AS overdue_loans,
  COUNT(l.id) FILTER (WHERE l.status = 'closed')                    AS repaid_loans,
  ROUND(COALESCE(SUM(COALESCE(l.outstanding_principal, 0) + COALESCE(l.outstanding_interest, 0) + COALESCE(l.outstanding_penalty, 0))
           FILTER (WHERE l.status IN ('active', 'overdue')), 0), 2) AS outstanding,
  COALESCE(SUM(l.principal) FILTER (WHERE l.status <> 'reversed'), 0) AS total_borrowed,
  MIN(l.due_date) FILTER (WHERE l.status IN ('active', 'overdue'))  AS next_due_date,
  MAX(l.disbursed_at) FILTER (WHERE l.status <> 'reversed')         AS last_disbursed_at,
  (SELECT COUNT(*) FROM public.loan_applications a
    WHERE a.client_id = c.id AND a.status IN ('applied', 'approved') AND a.disbursed_loan_id IS NULL) AS pending_applications
FROM public.clients c
LEFT JOIN public.loans l ON l.client_id = c.id
GROUP BY c.id;
