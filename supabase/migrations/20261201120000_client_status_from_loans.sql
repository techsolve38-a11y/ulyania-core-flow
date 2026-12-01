-- Connect clients to their loans:
--  * client status follows their loans automatically (blocked stays manual),
--  * blocked clients can't get new loan applications,
--  * a per-client loan summary view for lists.

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS blocked_reason text,
  ADD COLUMN IF NOT EXISTS blocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz;

-- Status from loans. Order matters: blocked > delinquent > active > loyal > trusted > new.
CREATE OR REPLACE FUNCTION public.compute_client_status(_client_id uuid, _current text DEFAULT NULL)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN _current = 'blocked' THEN 'blocked'
    WHEN bool_or(l.status = 'overdue') THEN 'delinquent'
    WHEN bool_or(l.status = 'active') THEN 'active'
    WHEN count(*) FILTER (WHERE l.status = 'closed') >= 3 THEN 'loyal'
    WHEN count(*) FILTER (WHERE l.status = 'closed') >= 1 THEN 'trusted'
    ELSE 'new'
  END
  FROM public.loans l
  WHERE l.client_id = _client_id AND l.status <> 'reversed';
$$;

-- Any status written to a client (other than blocked) is replaced by the computed one.
CREATE OR REPLACE FUNCTION public.set_client_status_from_loans()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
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
DROP TRIGGER IF EXISTS set_client_status_from_loans ON public.clients;
CREATE TRIGGER set_client_status_from_loans BEFORE INSERT OR UPDATE OF status ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.set_client_status_from_loans();

-- When a loan is created, changes status, or is removed, refresh its client.
CREATE OR REPLACE FUNCTION public.refresh_client_status_on_loan_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.client_id IS NOT NULL THEN
    UPDATE public.clients SET status = public.compute_client_status(id, status)
     WHERE id = NEW.client_id AND status <> 'blocked'
       AND status IS DISTINCT FROM public.compute_client_status(id, status);
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.client_id IS NOT NULL
     AND (TG_OP = 'DELETE' OR OLD.client_id IS DISTINCT FROM NEW.client_id) THEN
    UPDATE public.clients SET status = public.compute_client_status(id, status)
     WHERE id = OLD.client_id AND status <> 'blocked'
       AND status IS DISTINCT FROM public.compute_client_status(id, status);
  END IF;
  RETURN NULL;
END; $$;
DROP TRIGGER IF EXISTS refresh_client_status_on_loan_change ON public.loans;
CREATE TRIGGER refresh_client_status_on_loan_change
  AFTER INSERT OR DELETE OR UPDATE OF status, client_id ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.refresh_client_status_on_loan_change();

-- Admin / back office block or unblock a client.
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
    UPDATE public.clients SET status = 'new' -- trigger replaces this with the computed status
     WHERE id = _client_id RETURNING status INTO v_status;
  END IF;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Client not found'; END IF;
  RETURN v_status;
END; $$;
REVOKE ALL ON FUNCTION public.set_client_blocked(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_client_blocked(uuid, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.compute_client_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_client_status(uuid, text) TO authenticated;

-- Blocked clients can't get new applications (checked alongside the loan limit).
CREATE OR REPLACE FUNCTION public.block_applications_for_blocked_clients()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_reason text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved') THEN
    SELECT blocked_reason INTO v_reason FROM public.clients WHERE id = NEW.client_id AND status = 'blocked';
    IF FOUND THEN
      RAISE EXCEPTION 'This client is blocked (%). Unblock them on their page first.', COALESCE(v_reason, 'no reason given');
    END IF;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS block_applications_for_blocked_clients ON public.loan_applications;
CREATE TRIGGER block_applications_for_blocked_clients BEFORE INSERT OR UPDATE ON public.loan_applications
  FOR EACH ROW EXECUTE FUNCTION public.block_applications_for_blocked_clients();

-- Per-client loan figures. security_invoker: callers only see clients/loans they're allowed to.
CREATE OR REPLACE VIEW public.client_loan_summary WITH (security_invoker = on) AS
SELECT
  c.id AS client_id,
  COUNT(l.id) FILTER (WHERE l.status <> 'reversed')                 AS total_loans,
  COUNT(l.id) FILTER (WHERE l.status IN ('active', 'overdue'))      AS active_loans,
  COUNT(l.id) FILTER (WHERE l.status = 'overdue')                   AS overdue_loans,
  COUNT(l.id) FILTER (WHERE l.status = 'closed')                    AS repaid_loans,
  COALESCE(SUM(COALESCE(l.outstanding_principal, 0) + COALESCE(l.outstanding_interest, 0) + COALESCE(l.outstanding_penalty, 0))
           FILTER (WHERE l.status IN ('active', 'overdue')), 0)     AS outstanding,
  COALESCE(SUM(l.principal) FILTER (WHERE l.status <> 'reversed'), 0) AS total_borrowed,
  MIN(l.due_date) FILTER (WHERE l.status IN ('active', 'overdue'))  AS next_due_date,
  MAX(l.disbursed_at) FILTER (WHERE l.status <> 'reversed')         AS last_disbursed_at,
  (SELECT COUNT(*) FROM public.loan_applications a
    WHERE a.client_id = c.id AND a.status IN ('applied', 'approved') AND a.disbursed_loan_id IS NULL) AS pending_applications
FROM public.clients c
LEFT JOIN public.loans l ON l.client_id = c.id
GROUP BY c.id;
GRANT SELECT ON public.client_loan_summary TO authenticated;

-- Bring every existing client's status in line with their loans.
UPDATE public.clients SET status = status WHERE status <> 'blocked';
