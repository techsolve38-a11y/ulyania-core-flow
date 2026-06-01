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
BEGIN
  FOR r IN
    SELECT id, due_date, last_penalty_date, interest_amount,
           outstanding_principal, outstanding_interest, outstanding_penalty
    FROM public.loans
    WHERE status IN ('active','overdue')
      AND due_date IS NOT NULL
      AND (due_date AT TIME ZONE 'UTC')::date < CURRENT_DATE
      AND (COALESCE(outstanding_principal,0) + COALESCE(outstanding_interest,0)) > 0
  LOOP
    max_penalty := COALESCE(r.interest_amount, 0) * cap_ratio;
    remaining_cap := max_penalty - COALESCE(r.outstanding_penalty, 0);

    charge_from := GREATEST(
      COALESCE(r.last_penalty_date, (r.due_date AT TIME ZONE 'UTC')::date),
      (r.due_date AT TIME ZONE 'UTC')::date
    );
    days_to_charge := (CURRENT_DATE - charge_from);

    IF days_to_charge > 0 AND remaining_cap > 0 THEN
      raw_penalty := days_to_charge * penalty_per_day;
      added := LEAST(raw_penalty, remaining_cap);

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
      -- Past due but cap reached or already charged today; just ensure overdue status
      UPDATE public.loans
      SET status = 'overdue', updated_at = now()
      WHERE id = r.id AND status <> 'overdue';
    END IF;
  END LOOP;
END;
$function$;