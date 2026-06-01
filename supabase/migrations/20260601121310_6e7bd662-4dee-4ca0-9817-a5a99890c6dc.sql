-- Track last day a daily penalty was applied so we don't double-charge
ALTER TABLE public.loans
  ADD COLUMN IF NOT EXISTS last_penalty_date date;

-- Daily overdue penalty engine: KES 20/day for every loan past its due date
-- with an outstanding principal+interest balance. Days already charged are skipped.
CREATE OR REPLACE FUNCTION public.apply_overdue_penalties()
RETURNS TABLE(loan_id uuid, days_charged int, penalty_added numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  charge_from date;
  days_to_charge int;
  penalty_per_day constant numeric := 20;
  added numeric;
BEGIN
  FOR r IN
    SELECT id, due_date, last_penalty_date,
           outstanding_principal, outstanding_interest
    FROM public.loans
    WHERE status IN ('active','overdue')
      AND due_date IS NOT NULL
      AND (due_date AT TIME ZONE 'UTC')::date < CURRENT_DATE
      AND (COALESCE(outstanding_principal,0) + COALESCE(outstanding_interest,0)) > 0
  LOOP
    charge_from := GREATEST(
      COALESCE(r.last_penalty_date, (r.due_date AT TIME ZONE 'UTC')::date),
      (r.due_date AT TIME ZONE 'UTC')::date
    );
    days_to_charge := (CURRENT_DATE - charge_from);
    IF days_to_charge > 0 THEN
      added := days_to_charge * penalty_per_day;
      UPDATE public.loans
      SET outstanding_penalty = COALESCE(outstanding_penalty,0) + added,
          total_due = COALESCE(total_due,0) + added,
          status = 'overdue',
          last_penalty_date = CURRENT_DATE,
          updated_at = now()
      WHERE id = r.id;

      loan_id := r.id;
      days_charged := days_to_charge;
      penalty_added := added;
      RETURN NEXT;
    ELSE
      -- past due but already charged today; just flip status
      UPDATE public.loans SET status = 'overdue', updated_at = now()
      WHERE id = r.id AND status <> 'overdue';
    END IF;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.apply_overdue_penalties() TO service_role;

-- Enable realtime on loans so the UI updates without refresh
ALTER TABLE public.loans REPLICA IDENTITY FULL;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'loans'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.loans';
  END IF;
END $$;

-- Schedule the engine to run daily at 00:05 UTC
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'apply-overdue-penalties-daily') THEN
    PERFORM cron.unschedule('apply-overdue-penalties-daily');
  END IF;
  PERFORM cron.schedule(
    'apply-overdue-penalties-daily',
    '5 0 * * *',
    $cron$ SELECT public.apply_overdue_penalties(); $cron$
  );
END $$;