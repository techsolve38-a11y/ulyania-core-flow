-- Activity log: who did what, when. Written by triggers (users can't edit or delete it);
-- readable by admins only. Past activity reconstructed from existing "who" columns.

CREATE TABLE IF NOT EXISTS public.audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  user_id uuid,
  action text NOT NULL,            -- created | updated | deleted (or a specific verb for reconstructed rows)
  table_name text NOT NULL,
  record_id text,
  summary text NOT NULL,
  changes jsonb,                   -- updates: {"column": {"from": .., "to": ..}}
  source text NOT NULL DEFAULT 'live' CHECK (source IN ('live', 'reconstructed'))
);
CREATE INDEX IF NOT EXISTS idx_audit_log_at ON public.audit_log (at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_user ON public.audit_log (user_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_table ON public.audit_log (table_name, at DESC);

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audit_log FROM anon, authenticated;
GRANT SELECT ON public.audit_log TO authenticated;
GRANT ALL ON public.audit_log TO service_role;
DROP POLICY IF EXISTS "Admins read the activity log" ON public.audit_log;
CREATE POLICY "Admins read the activity log" ON public.audit_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Human-readable one-liner for a change.
CREATE OR REPLACE FUNCTION public.audit_summary(_table text, _op text, n jsonb, o jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  r jsonb := COALESCE(n, o);
  amt text;
BEGIN
  CASE _table
  WHEN 'transactions' THEN
    amt := to_char(GREATEST(COALESCE((r->>'credit')::numeric, 0), COALESCE((r->>'debit')::numeric, 0)), 'FM999,999,990.##');
    IF _op = 'INSERT' THEN
      RETURN CASE
        WHEN r->>'reversal_of' IS NOT NULL THEN 'Reversal entry KES ' || amt
        WHEN r->>'payment_provider' = 'fee' THEN 'Recorded fee payment KES ' || amt
        WHEN COALESCE((r->>'debit')::numeric, 0) > 0 THEN 'Recorded payout KES ' || amt || ' — ' || COALESCE(left(r->>'description', 80), '')
        WHEN r->>'match_status' = 'pending_approval' THEN 'Submitted collection KES ' || amt || ' for approval'
        ELSE 'Recorded payment KES ' || amt || COALESCE(' (' || (r->>'provider_transaction_id') || ')', '')
      END;
    ELSIF _op = 'UPDATE' THEN
      IF n->>'match_status' IS DISTINCT FROM o->>'match_status' THEN
        RETURN 'Payment KES ' || amt || ': ' || COALESCE(o->>'match_status', '—') || ' → ' || COALESCE(n->>'match_status', '—')
               || COALESCE(' (' || (n->>'reversal_reason') || ')', '');
      END IF;
      RETURN 'Edited payment KES ' || amt;
    ELSE RETURN 'Deleted payment KES ' || amt; END IF;
  WHEN 'loans' THEN
    IF _op = 'INSERT' THEN RETURN 'Disbursed loan KES ' || to_char((r->>'principal')::numeric, 'FM999,999,990') || ' to ' || COALESCE(r->>'client_code', '?'); END IF;
    IF _op = 'UPDATE' AND n->>'status' IS DISTINCT FROM o->>'status' THEN
      RETURN 'Loan ' || COALESCE(r->>'client_code', '') || ': ' || COALESCE(o->>'status', '') || ' → ' || COALESCE(n->>'status', '')
             || COALESCE(' (' || (n->>'reversal_reason') || ')', '');
    END IF;
    IF _op = 'UPDATE' THEN RETURN 'Changed loan ' || COALESCE(r->>'client_code', ''); END IF;
    RETURN 'Deleted loan ' || COALESCE(r->>'client_code', '');
  WHEN 'loan_applications' THEN
    IF _op = 'INSERT' THEN RETURN 'New application KES ' || to_char((r->>'principal')::numeric, 'FM999,999,990') || ' for ' || COALESCE(r->>'client_code', '?'); END IF;
    IF _op = 'UPDATE' AND n->>'status' IS DISTINCT FROM o->>'status' THEN
      RETURN 'Application ' || COALESCE(r->>'client_code', '') || ' KES ' || to_char((r->>'principal')::numeric, 'FM999,999,990')
             || ': ' || COALESCE(o->>'status', '') || ' → ' || COALESCE(n->>'status', '')
             || COALESCE(' (' || (n->>'rejection_reason') || ')', '');
    END IF;
    IF _op = 'UPDATE' THEN RETURN 'Edited application ' || COALESCE(r->>'client_code', ''); END IF;
    RETURN 'Deleted application ' || COALESCE(r->>'client_code', '') || ' KES ' || COALESCE(r->>'principal', '');
  WHEN 'clients' THEN
    IF _op = 'INSERT' THEN RETURN 'Registered client ' || COALESCE(r->>'name', '') || ' (' || COALESCE(r->>'client_code', '') || ')'; END IF;
    IF _op = 'UPDATE' AND n->>'status' IS DISTINCT FROM o->>'status' AND (n->>'status' = 'blocked' OR o->>'status' = 'blocked') THEN
      RETURN CASE WHEN n->>'status' = 'blocked' THEN 'Blocked client ' ELSE 'Unblocked client ' END || COALESCE(r->>'name', '')
             || COALESCE(' (' || (n->>'blocked_reason') || ')', '');
    END IF;
    IF _op = 'UPDATE' AND n->>'loan_limit_override' IS DISTINCT FROM o->>'loan_limit_override' THEN
      RETURN 'Loan limit for ' || COALESCE(r->>'name', '') || ': ' || COALESCE(n->>'loan_limit_override', 'automatic')
             || COALESCE(' (' || (n->>'loan_limit_override_reason') || ')', '');
    END IF;
    IF _op = 'UPDATE' THEN RETURN 'Edited client ' || COALESCE(r->>'name', ''); END IF;
    RETURN 'Deleted client ' || COALESCE(r->>'name', '');
  WHEN 'expenses' THEN
    RETURN CASE _op WHEN 'INSERT' THEN 'Recorded expense' WHEN 'UPDATE' THEN 'Edited expense' ELSE 'Deleted expense' END
           || ' KES ' || to_char((r->>'amount')::numeric, 'FM999,999,990.##') || ' — ' || COALESCE(r->>'category', '') || COALESCE(': ' || left(r->>'description', 60), '');
  WHEN 'loan_restructures' THEN
    IF _op = 'INSERT' THEN RETURN 'Proposed loan restructure'; END IF;
    IF n->>'status' IS DISTINCT FROM o->>'status' THEN RETURN 'Restructure ' || COALESCE(n->>'status', '') || COALESCE(' (' || (n->>'review_note') || ')', ''); END IF;
    RETURN 'Changed restructure';
  WHEN 'user_roles' THEN
    RETURN CASE _op WHEN 'INSERT' THEN 'Gave role ' WHEN 'DELETE' THEN 'Removed role ' ELSE 'Changed role to ' END || COALESCE(r->>'role', '');
  WHEN 'app_settings' THEN
    RETURN 'Changed settings: ' || COALESCE(r->>'key', '');
  WHEN 'fee_payments' THEN
    RETURN 'Fee KES ' || to_char((r->>'amount')::numeric, 'FM999,999,990.##') || ' (' || COALESCE(r->>'via', '') || ')';
  ELSE
    RETURN initcap(lower(_op)) || ' ' || _table;
  END CASE;
END; $$;

CREATE OR REPLACE FUNCTION public.audit_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  n jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  o jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_changes jsonb := NULL;
  k text;
BEGIN
  -- Automatic system work (daily penalties, background jobs) is not a person's action.
  IF v_uid IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(key, jsonb_build_object('from', o->key, 'to', n->key)) INTO v_changes
    FROM jsonb_object_keys(n) AS key
    WHERE key NOT IN ('updated_at', 'matched_at') AND n->key IS DISTINCT FROM o->key;
    IF v_changes IS NULL THEN RETURN NEW; END IF;  -- nothing really changed
  ELSIF TG_OP = 'INSERT' THEN
    v_changes := n - 'provider_payload' - 'documents';
  ELSE
    v_changes := o - 'provider_payload' - 'documents';
  END IF;
  INSERT INTO public.audit_log (user_id, action, table_name, record_id, summary, changes)
  VALUES (v_uid, CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'UPDATE' THEN 'updated' ELSE 'deleted' END,
          TG_TABLE_NAME, COALESCE(n->>'id', o->>'id', n->>'key', o->>'key'),
          public.audit_summary(TG_TABLE_NAME, TG_OP, n, o), v_changes);
  RETURN COALESCE(NEW, OLD);
END; $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients','loans','loan_applications','transactions','expenses',
                           'loan_restructures','user_roles','app_settings','fee_payments'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_changes ON public.%I', t);
    EXECUTE format('CREATE TRIGGER audit_changes AFTER INSERT OR UPDATE OR DELETE ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.audit_changes()', t);
  END LOOP;
END $$;

-- Past activity, from the "who" columns that already exist.
INSERT INTO public.audit_log (at, user_id, action, table_name, record_id, summary, source)
SELECT t.posted_at, t.posted_by, 'created', 'transactions', t.id::text,
       CASE WHEN t.reversal_of IS NOT NULL THEN 'Reversal entry KES ' || to_char(GREATEST(t.credit, t.debit), 'FM999,999,990.##')
            WHEN t.debit > 0 THEN 'Recorded payout KES ' || to_char(t.debit, 'FM999,999,990.##') || ' — ' || COALESCE(left(t.description, 80), '')
            WHEN t.payment_provider = 'fee' THEN 'Recorded fee payment KES ' || to_char(t.credit, 'FM999,999,990.##')
            ELSE 'Recorded payment KES ' || to_char(t.credit, 'FM999,999,990.##') || COALESCE(' (' || t.provider_transaction_id || ')', '') END,
       'reconstructed'
FROM public.transactions t
WHERE t.posted_by IS NOT NULL AND t.posted_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.audit_log a WHERE a.table_name = 'transactions' AND a.record_id = t.id::text);

INSERT INTO public.audit_log (at, user_id, action, table_name, record_id, summary, source)
SELECT t.reversed_at, t.reversed_by, 'reversed', 'transactions', t.id::text,
       'Reversed payment KES ' || to_char(t.credit, 'FM999,999,990.##') || COALESCE(' (' || t.reversal_reason || ')', ''), 'reconstructed'
FROM public.transactions t WHERE t.reversed_by IS NOT NULL AND t.reversal_of IS NULL;

INSERT INTO public.audit_log (at, user_id, action, table_name, record_id, summary, source)
SELECT a.approved_at, a.approved_by, 'approved', 'loan_applications', a.id::text,
       'Approved application KES ' || to_char(a.principal, 'FM999,999,990') || ' for ' || a.client_code, 'reconstructed'
FROM public.loan_applications a WHERE a.approved_by IS NOT NULL AND a.approved_at IS NOT NULL;

INSERT INTO public.audit_log (at, user_id, action, table_name, record_id, summary, source)
SELECT l.reversed_at, l.reversed_by, 'reversed', 'loans', l.id::text,
       'Reversed loan ' || l.client_code || ' KES ' || to_char(l.principal, 'FM999,999,990') || COALESCE(' (' || l.reversal_reason || ')', ''), 'reconstructed'
FROM public.loans l WHERE l.reversed_by IS NOT NULL;

INSERT INTO public.audit_log (at, user_id, action, table_name, record_id, summary, source)
SELECT e.created_at, e.created_by, 'created', 'expenses', e.id::text,
       'Recorded expense KES ' || to_char(e.amount, 'FM999,999,990.##') || ' — ' || e.category || COALESCE(': ' || left(e.description, 60), ''), 'reconstructed'
FROM public.expenses e WHERE e.created_by IS NOT NULL;

INSERT INTO public.audit_log (at, user_id, action, table_name, record_id, summary, source)
SELECT r.proposed_at, r.proposed_by, 'created', 'loan_restructures', r.id::text, 'Proposed loan restructure', 'reconstructed'
FROM public.loan_restructures r WHERE r.proposed_by IS NOT NULL
UNION ALL
SELECT r.reviewed_at, r.reviewed_by, r.status, 'loan_restructures', r.id::text, 'Restructure ' || r.status || COALESCE(' (' || r.review_note || ')', ''), 'reconstructed'
FROM public.loan_restructures r WHERE r.reviewed_by IS NOT NULL;

-- Sign-in history (from the login system), admins only.
CREATE OR REPLACE FUNCTION public.admin_sign_in_history(_since timestamptz DEFAULT now() - interval '90 days')
RETURNS TABLE (at timestamptz, user_id uuid, email text, action text, ip text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'auth'
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only an admin can view sign-in history'; END IF;
  RETURN QUERY
  SELECT e.created_at, NULLIF(e.payload->>'actor_id', '')::uuid, e.payload->>'actor_username', e.payload->>'action', e.ip_address::text
  FROM auth.audit_log_entries e
  WHERE e.created_at >= _since
    AND e.payload->>'action' IN ('login', 'logout', 'user_recovery_requested', 'user_updated_password')
    AND COALESCE(e.payload->>'actor_username', '') NOT LIKE '%@example.invalid'   -- automated test accounts
  ORDER BY e.created_at DESC
  LIMIT 2000;
END; $$;
REVOKE ALL ON FUNCTION public.admin_sign_in_history(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sign_in_history(timestamptz) TO authenticated;
