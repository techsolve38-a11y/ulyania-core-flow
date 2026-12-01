-- Loan limits (automatic from repayment history, admin override) and
-- loan restructuring (back office proposes, admin approves).

-- ===================================================================
-- 1. LOAN LIMITS
-- ===================================================================

INSERT INTO public.app_settings (key, value) VALUES (
  'loan_limits',
  '{"startingLimit":10000,"stepUp":2000,"stepDown":2000,"minLimit":5000,"maxLimit":50000,"graceDays":3}'::jsonb
) ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS loan_limit_override numeric CHECK (loan_limit_override IS NULL OR loan_limit_override >= 0),
  ADD COLUMN IF NOT EXISTS loan_limit_override_reason text,
  ADD COLUMN IF NOT EXISTS loan_limit_override_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS loan_limit_override_at timestamptz;

ALTER TABLE public.loan_applications
  ADD COLUMN IF NOT EXISTS limit_override_reason text,
  ADD COLUMN IF NOT EXISTS limit_override_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.loans
  ADD COLUMN IF NOT EXISTS restructured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS restructure_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_since_restructure numeric NOT NULL DEFAULT 0;

-- Limit for one client, with the numbers behind it so staff can see why.
CREATE OR REPLACE FUNCTION public.client_loan_limit(_client_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  s jsonb;
  v_start numeric; v_up numeric; v_down numeric; v_min numeric; v_max numeric; v_grace int;
  v_on_time int; v_late int; v_restr int;
  v_auto numeric;
  c public.clients%ROWTYPE;
BEGIN
  SELECT value INTO s FROM public.app_settings WHERE key = 'loan_limits';
  v_start := COALESCE((s->>'startingLimit')::numeric, 10000);
  v_up    := COALESCE((s->>'stepUp')::numeric, 2000);
  v_down  := COALESCE((s->>'stepDown')::numeric, 2000);
  v_min   := COALESCE((s->>'minLimit')::numeric, 5000);
  v_max   := COALESCE((s->>'maxLimit')::numeric, 50000);
  v_grace := COALESCE((s->>'graceDays')::int, 3);

  IF auth.uid() IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT * INTO c FROM public.clients WHERE id = _client_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  WITH closed AS (
    SELECT l.due_date,
           (SELECT max(t.transaction_date) FROM public.transactions t
             WHERE t.loan_id = l.id AND t.match_status = 'posted' AND COALESCE(t.credit, 0) > 0) AS paid_off
    FROM public.loans l
    WHERE l.client_id = _client_id AND l.status = 'closed' AND l.restructure_count = 0
  )
  SELECT count(*) FILTER (WHERE paid_off IS NOT NULL AND paid_off <= due_date + make_interval(days => v_grace)),
         count(*) FILTER (WHERE paid_off IS NOT NULL AND paid_off >  due_date + make_interval(days => v_grace))
    INTO v_on_time, v_late
  FROM closed;

  SELECT count(*) INTO v_restr FROM public.loans
   WHERE client_id = _client_id AND restructure_count > 0 AND status <> 'reversed';

  v_auto := LEAST(v_max, GREATEST(v_min, v_start + v_up * v_on_time - v_down * (v_late + v_restr)));

  RETURN jsonb_build_object(
    'limit', COALESCE(c.loan_limit_override, v_auto),
    'auto_limit', v_auto,
    'override', c.loan_limit_override,
    'override_reason', c.loan_limit_override_reason,
    'override_at', c.loan_limit_override_at,
    'on_time_loans', v_on_time,
    'late_loans', v_late,
    'restructured_loans', v_restr,
    'rules', jsonb_build_object('startingLimit', v_start, 'stepUp', v_up, 'stepDown', v_down,
                                'minLimit', v_min, 'maxLimit', v_max, 'graceDays', v_grace)
  );
END; $$;

-- Admin sets or clears (pass NULL) a client's limit override.
CREATE OR REPLACE FUNCTION public.set_client_loan_limit(_client_id uuid, _limit numeric, _reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can change a client''s loan limit';
  END IF;
  IF _limit IS NOT NULL AND _limit < 0 THEN RAISE EXCEPTION 'Limit cannot be negative'; END IF;
  IF _limit IS NOT NULL AND length(trim(COALESCE(_reason, ''))) < 10 THEN
    RAISE EXCEPTION 'Give a reason of at least 10 characters';
  END IF;
  UPDATE public.clients SET
    loan_limit_override = _limit,
    loan_limit_override_reason = CASE WHEN _limit IS NULL THEN NULL ELSE trim(_reason) END,
    loan_limit_override_by = CASE WHEN _limit IS NULL THEN NULL ELSE auth.uid() END,
    loan_limit_override_at = CASE WHEN _limit IS NULL THEN NULL ELSE now() END
  WHERE id = _client_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Client not found'; END IF;
  RETURN public.client_loan_limit(_client_id);
END; $$;

-- Only admins may change override columns, however the update arrives.
CREATE OR REPLACE FUNCTION public.guard_client_limit_override()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') AND (
       NEW.loan_limit_override IS DISTINCT FROM OLD.loan_limit_override
    OR NEW.loan_limit_override_reason IS DISTINCT FROM OLD.loan_limit_override_reason
    OR NEW.loan_limit_override_by IS DISTINCT FROM OLD.loan_limit_override_by
    OR NEW.loan_limit_override_at IS DISTINCT FROM OLD.loan_limit_override_at) THEN
    RAISE EXCEPTION 'Only an admin can change a client''s loan limit';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS guard_client_limit_override ON public.clients;
CREATE TRIGGER guard_client_limit_override BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.guard_client_limit_override();

-- Block applications (and approvals) above the limit unless an admin gave a reason.
CREATE OR REPLACE FUNCTION public.enforce_loan_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := v_uid IS NOT NULL AND public.has_role(v_uid, 'admin');
  v_limit numeric;
  v_check boolean;
BEGIN
  IF v_uid IS NULL THEN RETURN NEW; END IF; -- server-side maintenance

  -- Override fields can only be set by an admin.
  IF TG_OP = 'INSERT' THEN
    IF NOT v_is_admin THEN NEW.limit_override_reason := NULL; NEW.limit_override_by := NULL; END IF;
  ELSIF (NEW.limit_override_reason IS DISTINCT FROM OLD.limit_override_reason
      OR NEW.limit_override_by IS DISTINCT FROM OLD.limit_override_by) AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Only an admin can override the loan limit';
  END IF;

  v_check := TG_OP = 'INSERT'
          OR (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved')
          OR (NEW.principal IS DISTINCT FROM OLD.principal AND NEW.status IN ('applied', 'pending', 'approved'));
  IF NOT v_check THEN RETURN NEW; END IF;

  v_limit := (public.client_loan_limit(NEW.client_id)->>'limit')::numeric;
  IF v_limit IS NULL OR NEW.principal <= v_limit THEN RETURN NEW; END IF;

  IF length(trim(COALESCE(NEW.limit_override_reason, ''))) >= 10 THEN
    IF v_is_admin THEN
      NEW.limit_override_by := v_uid;
      RETURN NEW;
    END IF;
    -- Approved earlier by an admin at submission, and amount unchanged since.
    IF TG_OP = 'UPDATE' AND OLD.limit_override_by IS NOT NULL
       AND NEW.limit_override_by = OLD.limit_override_by
       AND NEW.principal = OLD.principal THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'KES % is above this client''s loan limit of KES %. An admin must override it with a reason.',
    to_char(NEW.principal, 'FM999,999,990'), to_char(v_limit, 'FM999,999,990');
END; $$;
DROP TRIGGER IF EXISTS enforce_loan_limit ON public.loan_applications;
CREATE TRIGGER enforce_loan_limit BEFORE INSERT OR UPDATE ON public.loan_applications
  FOR EACH ROW EXECUTE FUNCTION public.enforce_loan_limit();

-- ===================================================================
-- 2. LOAN RESTRUCTURING
-- ===================================================================

CREATE TABLE IF NOT EXISTS public.loan_restructures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  agreement_notes text NOT NULL,
  new_due_date timestamptz,
  penalty_waiver numeric NOT NULL DEFAULT 0 CHECK (penalty_waiver >= 0),
  restructure_fee numeric NOT NULL DEFAULT 0 CHECK (restructure_fee >= 0),
  installments jsonb,            -- [{ "due_date": "YYYY-MM-DD", "amount": 1234 }]
  before_terms jsonb NOT NULL,   -- loan figures when proposed
  after_terms jsonb,             -- loan figures after approval
  proposed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  proposed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_loan_restructures_one_pending
  ON public.loan_restructures (loan_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_loan_restructures_loan ON public.loan_restructures (loan_id);

CREATE TABLE IF NOT EXISTS public.loan_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  restructure_id uuid NOT NULL REFERENCES public.loan_restructures(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  due_date date NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (loan_id, seq)
);

-- Read access follows the loans table's own visibility rules; writes only via the functions below.
ALTER TABLE public.loan_restructures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_installments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.loan_restructures, public.loan_installments TO authenticated;
GRANT ALL ON public.loan_restructures, public.loan_installments TO service_role;
DROP POLICY IF EXISTS "Staff view restructures of visible loans" ON public.loan_restructures;
CREATE POLICY "Staff view restructures of visible loans" ON public.loan_restructures FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.loans l WHERE l.id = loan_restructures.loan_id));
DROP POLICY IF EXISTS "Staff view installments of visible loans" ON public.loan_installments;
CREATE POLICY "Staff view installments of visible loans" ON public.loan_installments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.loans l WHERE l.id = loan_installments.loan_id));

-- Restructure fields on loans can only change through approve_loan_restructure.
CREATE OR REPLACE FUNCTION public.guard_loan_restructure_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND current_setting('app.restructuring', true) IS DISTINCT FROM 'on' AND (
       NEW.restructured IS DISTINCT FROM OLD.restructured
    OR NEW.restructure_count IS DISTINCT FROM OLD.restructure_count
    OR NEW.penalty_since_restructure IS DISTINCT FROM OLD.penalty_since_restructure) THEN
    RAISE EXCEPTION 'Use the restructure approval to restructure a loan';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS guard_loan_restructure_fields ON public.loans;
CREATE TRIGGER guard_loan_restructure_fields BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.guard_loan_restructure_fields();

-- Money paid towards a loan since its latest restructure was approved.
CREATE OR REPLACE FUNCTION public.loan_paid_since_restructure(_loan_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $$
  SELECT GREATEST(0,
      COALESCE((r.after_terms->>'balance')::numeric, 0)
    + COALESCE(l.penalty_since_restructure, 0)
    - (COALESCE(l.outstanding_principal, 0) + COALESCE(l.outstanding_interest, 0) + COALESCE(l.outstanding_penalty, 0)))
  FROM public.loans l
  JOIN LATERAL (SELECT after_terms FROM public.loan_restructures
                 WHERE loan_id = l.id AND status = 'approved'
                 ORDER BY reviewed_at DESC LIMIT 1) r ON true
  WHERE l.id = _loan_id;
$$;

-- Installment schedule with how much of each is paid (payments fill installments in order).
CREATE OR REPLACE FUNCTION public.loan_installment_schedule(_loan_id uuid)
RETURNS TABLE (seq int, due_date date, amount numeric, paid numeric, status text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $$
  -- Runs with the caller's permissions, so table visibility rules apply.
  WITH p AS (SELECT COALESCE(public.loan_paid_since_restructure(_loan_id), 0) AS paid),
  i AS (
    SELECT li.seq, li.due_date, li.amount,
           SUM(li.amount) OVER (ORDER BY li.seq) - li.amount AS before_amt
    FROM public.loan_installments li WHERE li.loan_id = _loan_id
  )
  SELECT i.seq, i.due_date, i.amount,
         LEAST(i.amount, GREATEST(0, p.paid - i.before_amt)) AS paid,
         CASE WHEN p.paid - i.before_amt >= i.amount - 0.009 THEN 'paid'
              WHEN i.due_date < CURRENT_DATE THEN 'missed'
              WHEN p.paid > i.before_amt THEN 'partly_paid'
              ELSE 'upcoming' END
  FROM i, p
  ORDER BY i.seq;
$$;

CREATE OR REPLACE FUNCTION public.propose_loan_restructure(
  _loan_id uuid,
  _agreement_notes text,
  _new_due_date timestamptz DEFAULT NULL,
  _penalty_waiver numeric DEFAULT 0,
  _restructure_fee numeric DEFAULT 0,
  _installments jsonb DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_loan public.loans%ROWTYPE;
  v_balance numeric;
  v_new_balance numeric;
  v_sum numeric := 0;
  v_prev date := NULL;
  v_item jsonb;
  v_date date;
  v_amt numeric;
  v_id uuid;
BEGIN
  IF NOT public.can_modify_transactions(v_uid) THEN
    RAISE EXCEPTION 'Only admin or back office can propose a restructure';
  END IF;
  IF length(trim(COALESCE(_agreement_notes, ''))) < 10 THEN
    RAISE EXCEPTION 'Describe the agreement with the client (at least 10 characters)';
  END IF;
  _penalty_waiver := COALESCE(_penalty_waiver, 0);
  _restructure_fee := COALESCE(_restructure_fee, 0);
  IF _penalty_waiver < 0 OR _restructure_fee < 0 THEN RAISE EXCEPTION 'Amounts cannot be negative'; END IF;

  SELECT * INTO v_loan FROM public.loans WHERE id = _loan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan not found'; END IF;
  IF v_loan.status NOT IN ('active', 'overdue') THEN
    RAISE EXCEPTION 'Only active or overdue loans can be restructured';
  END IF;
  IF EXISTS (SELECT 1 FROM public.loan_restructures WHERE loan_id = _loan_id AND status = 'pending') THEN
    RAISE EXCEPTION 'This loan already has a restructure waiting for approval';
  END IF;

  v_balance := COALESCE(v_loan.outstanding_principal, 0) + COALESCE(v_loan.outstanding_interest, 0)
             + COALESCE(v_loan.outstanding_penalty, 0);
  IF v_balance <= 0 THEN RAISE EXCEPTION 'This loan has no outstanding balance'; END IF;
  IF _penalty_waiver > COALESCE(v_loan.outstanding_penalty, 0) + 0.009 THEN
    RAISE EXCEPTION 'Penalty waiver (KES %) is more than the outstanding penalty (KES %)',
      _penalty_waiver, COALESCE(v_loan.outstanding_penalty, 0);
  END IF;
  v_new_balance := v_balance - _penalty_waiver + _restructure_fee;

  IF _installments IS NOT NULL AND jsonb_typeof(_installments) = 'array' AND jsonb_array_length(_installments) > 0 THEN
    IF jsonb_array_length(_installments) > 52 THEN RAISE EXCEPTION 'At most 52 installments'; END IF;
    FOR v_item IN SELECT * FROM jsonb_array_elements(_installments) LOOP
      v_date := (v_item->>'due_date')::date;
      v_amt := (v_item->>'amount')::numeric;
      IF v_date IS NULL OR v_amt IS NULL OR v_amt <= 0 THEN
        RAISE EXCEPTION 'Each installment needs a date and a positive amount';
      END IF;
      IF v_date < CURRENT_DATE THEN RAISE EXCEPTION 'Installment dates must be today or later'; END IF;
      IF v_prev IS NOT NULL AND v_date <= v_prev THEN
        RAISE EXCEPTION 'Installment dates must be in order, one per date';
      END IF;
      v_prev := v_date;
      v_sum := v_sum + v_amt;
    END LOOP;
    IF abs(v_sum - v_new_balance) > 1 THEN
      RAISE EXCEPTION 'Installments add up to KES % but the new balance is KES %', v_sum, v_new_balance;
    END IF;
    _new_due_date := (v_prev::timestamp + interval '23 hours 59 minutes') AT TIME ZONE 'Africa/Nairobi';
  ELSE
    _installments := NULL;
    IF _new_due_date IS NOT NULL AND _new_due_date <= now() THEN
      RAISE EXCEPTION 'The new due date must be in the future';
    END IF;
    IF _new_due_date IS NULL AND _penalty_waiver = 0 AND _restructure_fee = 0 THEN
      RAISE EXCEPTION 'Nothing to change: set a new due date, installments, a waiver or a fee';
    END IF;
  END IF;

  INSERT INTO public.loan_restructures (
    loan_id, client_id, agreement_notes, new_due_date, penalty_waiver, restructure_fee,
    installments, before_terms, proposed_by
  ) VALUES (
    _loan_id, v_loan.client_id, trim(_agreement_notes), _new_due_date, _penalty_waiver, _restructure_fee,
    _installments,
    jsonb_build_object(
      'due_date', v_loan.due_date, 'status', v_loan.status, 'total_due', v_loan.total_due,
      'outstanding_principal', COALESCE(v_loan.outstanding_principal, 0),
      'outstanding_interest', COALESCE(v_loan.outstanding_interest, 0),
      'outstanding_penalty', COALESCE(v_loan.outstanding_penalty, 0),
      'balance', v_balance, 'new_balance', v_new_balance),
    v_uid
  ) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.approve_loan_restructure(_restructure_id uuid, _note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  r public.loan_restructures%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  b jsonb;
  v_new_pen numeric; v_new_int numeric; v_new_due timestamptz; v_balance numeric;
  v_after jsonb;
  v_item jsonb; v_seq int := 0;
BEGIN
  IF NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only an admin can approve a restructure';
  END IF;
  SELECT * INTO r FROM public.loan_restructures WHERE id = _restructure_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restructure not found'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'This restructure has already been %', r.status; END IF;

  SELECT * INTO v_loan FROM public.loans WHERE id = r.loan_id FOR UPDATE;
  IF v_loan.status NOT IN ('active', 'overdue') THEN
    RAISE EXCEPTION 'The loan is now % and can no longer be restructured', v_loan.status;
  END IF;
  b := r.before_terms;
  IF abs(COALESCE(v_loan.outstanding_principal, 0) - (b->>'outstanding_principal')::numeric) > 0.009
     OR abs(COALESCE(v_loan.outstanding_interest, 0) - (b->>'outstanding_interest')::numeric) > 0.009
     OR abs(COALESCE(v_loan.outstanding_penalty, 0) - (b->>'outstanding_penalty')::numeric) > 0.009 THEN
    RAISE EXCEPTION 'The loan balance has changed since this was proposed (a payment was recorded). Reject it and propose again with the current figures.';
  END IF;

  v_new_pen := COALESCE(v_loan.outstanding_penalty, 0) - r.penalty_waiver;
  v_new_int := COALESCE(v_loan.outstanding_interest, 0) + r.restructure_fee;
  v_new_due := COALESCE(r.new_due_date, v_loan.due_date);
  v_balance := COALESCE(v_loan.outstanding_principal, 0) + v_new_int + v_new_pen;

  PERFORM set_config('app.restructuring', 'on', true);
  UPDATE public.loans SET
    outstanding_penalty = v_new_pen,
    outstanding_interest = v_new_int,
    total_due = COALESCE(total_due, 0) - r.penalty_waiver + r.restructure_fee,
    due_date = v_new_due,
    status = CASE WHEN v_new_due > now() THEN 'active' ELSE status END,
    last_penalty_date = CURRENT_DATE,
    restructured = true,
    restructure_count = restructure_count + 1,
    penalty_since_restructure = 0,
    updated_at = now()
  WHERE id = v_loan.id;
  PERFORM set_config('app.restructuring', 'off', true);

  DELETE FROM public.loan_installments WHERE loan_id = v_loan.id;
  IF r.installments IS NOT NULL THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(r.installments) LOOP
      v_seq := v_seq + 1;
      INSERT INTO public.loan_installments (loan_id, restructure_id, seq, due_date, amount)
      VALUES (v_loan.id, r.id, v_seq, (v_item->>'due_date')::date, (v_item->>'amount')::numeric);
    END LOOP;
  END IF;

  v_after := jsonb_build_object(
    'due_date', v_new_due,
    'outstanding_principal', COALESCE(v_loan.outstanding_principal, 0),
    'outstanding_interest', v_new_int,
    'outstanding_penalty', v_new_pen,
    'balance', v_balance,
    'installments', v_seq);
  UPDATE public.loan_restructures SET
    status = 'approved', after_terms = v_after, reviewed_by = v_uid, reviewed_at = now(),
    review_note = NULLIF(trim(COALESCE(_note, '')), '')
  WHERE id = r.id;
  RETURN v_after;
END; $$;

CREATE OR REPLACE FUNCTION public.reject_loan_restructure(_restructure_id uuid, _reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE r public.loan_restructures%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.loan_restructures WHERE id = _restructure_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restructure not found'; END IF;
  -- Admins reject; the person who proposed it may withdraw it.
  IF NOT (public.has_role(auth.uid(), 'admin') OR r.proposed_by = auth.uid()) THEN
    RAISE EXCEPTION 'Only an admin or the person who proposed it can reject this restructure';
  END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'This restructure has already been %', r.status; END IF;
  IF length(trim(COALESCE(_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason'; END IF;
  UPDATE public.loan_restructures SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
    review_note = trim(_reason)
  WHERE id = r.id;
END; $$;

REVOKE ALL ON FUNCTION public.propose_loan_restructure(uuid, text, timestamptz, numeric, numeric, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_loan_restructure(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_loan_restructure(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_client_loan_limit(uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.client_loan_limit(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.loan_installment_schedule(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.loan_paid_since_restructure(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.propose_loan_restructure(uuid, text, timestamptz, numeric, numeric, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_loan_restructure(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_loan_restructure(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_client_loan_limit(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.client_loan_limit(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.loan_installment_schedule(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.loan_paid_since_restructure(uuid) TO authenticated;

-- ===================================================================
-- 3. PENALTIES: skip loans awaiting a restructure decision; for
--    installment plans, charge only while an installment is missed.
-- ===================================================================

CREATE OR REPLACE FUNCTION public.apply_overdue_penalties()
 RETURNS TABLE(loan_id uuid, days_charged integer, penalty_added numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r RECORD;
  charge_from date;
  days_to_charge int;
  penalty_per_day constant numeric := 20;
  cap_ratio constant numeric := 0.75;
  raw_penalty numeric;
  max_penalty numeric;
  remaining_cap numeric;
  added numeric;
  v_missed date;
BEGIN
  FOR r IN
    SELECT l.id, l.due_date, l.last_penalty_date, l.interest_amount,
           l.outstanding_principal, l.outstanding_interest, l.outstanding_penalty, l.status,
           EXISTS (SELECT 1 FROM public.loan_installments i WHERE i.loan_id = l.id) AS has_plan
    FROM public.loans l
    WHERE l.status IN ('active','overdue')
      AND l.due_date IS NOT NULL
      AND (COALESCE(l.outstanding_principal,0) + COALESCE(l.outstanding_interest,0)) > 0
      -- Penalties pause while a restructure is waiting for approval. If it is rejected,
      -- the next run charges the paused days because last_penalty_date did not move.
      AND NOT EXISTS (SELECT 1 FROM public.loan_restructures x WHERE x.loan_id = l.id AND x.status = 'pending')
  LOOP
    IF r.has_plan THEN
      -- Oldest installment not fully covered by payments, if its date has passed.
      SELECT s.due_date INTO v_missed FROM public.loan_installment_schedule(r.id) s
        WHERE s.status = 'missed' ORDER BY s.seq LIMIT 1;
      IF v_missed IS NULL THEN
        UPDATE public.loans SET status = 'active', updated_at = now()
         WHERE id = r.id AND status = 'overdue';
        CONTINUE;
      END IF;
      charge_from := GREATEST(COALESCE(r.last_penalty_date, v_missed), v_missed);
    ELSE
      IF (r.due_date AT TIME ZONE 'UTC')::date >= CURRENT_DATE THEN CONTINUE; END IF;
      charge_from := GREATEST(
        COALESCE(r.last_penalty_date, (r.due_date AT TIME ZONE 'UTC')::date),
        (r.due_date AT TIME ZONE 'UTC')::date
      );
    END IF;

    max_penalty := COALESCE(r.interest_amount, 0) * cap_ratio;
    remaining_cap := max_penalty - COALESCE(r.outstanding_penalty, 0);
    days_to_charge := (CURRENT_DATE - charge_from);

    IF days_to_charge > 0 AND remaining_cap > 0 THEN
      raw_penalty := days_to_charge * penalty_per_day;
      added := LEAST(raw_penalty, remaining_cap);

      UPDATE public.loans
      SET outstanding_penalty = COALESCE(outstanding_penalty,0) + added,
          total_due = COALESCE(total_due,0) + added,
          penalty_since_restructure = CASE WHEN restructured THEN penalty_since_restructure + added
                                           ELSE penalty_since_restructure END,
          status = 'overdue',
          last_penalty_date = CURRENT_DATE,
          updated_at = now()
      WHERE id = r.id;

      loan_id := r.id;
      days_charged := days_to_charge;
      penalty_added := added;
      RETURN NEXT;
    ELSE
      UPDATE public.loans
      SET status = 'overdue', updated_at = now()
      WHERE id = r.id AND status <> 'overdue';
    END IF;
  END LOOP;
END;
$function$;
