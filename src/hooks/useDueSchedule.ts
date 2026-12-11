import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loanInstallments } from "@/lib/schedule";

export interface DueEntry {
  loanId: string;
  clientId: string;
  clientName: string;
  clientCode: string;
  loanType: string;
  /** Still unpaid for this installment */
  amount: number;
  /** The installment as scheduled (paid + unpaid) */
  scheduled: number;
  outstanding: number;
  date: Date;
  /** Unpaid from earlier installments as of Monday, included in `scheduled` */
  carried?: number;
}

export interface DayBucket {
  date: Date;
  entries: DueEntry[];
  /** Scheduled for the day */
  expected: number;
  /** Paid toward the day's installments */
  collected: number;
  /** Still unpaid for the day */
  left: number;
}

const startOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

const dayKey = (d: Date) => startOfDay(d).getTime();

/** Monday of the current week */
const startOfWeek = (ref = new Date()) => {
  const d = startOfDay(ref);
  const diff = (d.getDay() + 6) % 7; // Mon = 0
  d.setDate(d.getDate() - diff);
  return d;
};

export function useDueSchedule() {
  return useQuery({
    queryKey: ["dashboard", "due-schedule"],
    queryFn: async () => {
      const weekStart = startOfWeek();

      const [loansRes, clientsRes, appsRes, paysRes] = await Promise.all([
        supabase
          .from("loans")
          .select(
            "id, client_id, client_code, total_due, outstanding_principal, outstanding_interest, outstanding_penalty, disbursed_at, due_date, status, loan_application_id",
          )
          // Unpaid loans, plus loans repaid in full that still had installments this week or later.
          .or(`status.in.(active,overdue),and(status.eq.closed,due_date.gte.${weekStart.toISOString()})`),
        supabase.from("clients").select("id, name, client_code"),
        supabase.from("loan_applications").select("id, disbursed_loan_id, duration_weeks, loan_type"),
        // Repayments made this week, to work out what was carried over as of Monday.
        supabase
          .from("transactions")
          .select("loan_id, credit, fee_amount, allocation")
          .gt("credit", 0)
          .eq("match_status", "posted")
          .is("reversal_of", null)
          .is("reversed_at", null)
          .not("loan_id", "is", null)
          .gte("transaction_date", weekStart.toISOString()),
      ]);

      for (const result of [loansRes, clientsRes, appsRes, paysRes]) {
        if (result.error) throw result.error;
      }
      const clientMap = new Map((clientsRes.data ?? []).map((c: any) => [c.id, c]));
      const appByLoan = new Map<string, any>();
      const appById = new Map<string, any>();
      (appsRes.data ?? []).forEach((a: any) => {
        if (a.disbursed_loan_id) appByLoan.set(a.disbursed_loan_id, a);
        appById.set(a.id, a);
      });

      const paidThisWeek = new Map<string, number>();
      (paysRes.data ?? []).forEach((t: any) => {
        const a = t.allocation;
        const amt =
          a && typeof a === "object"
            ? Number(a.principal || 0) + Number(a.interest || 0)
            : Math.max(0, Number(t.credit || 0) - Number(t.fee_amount || 0));
        paidThisWeek.set(t.loan_id, (paidThisWeek.get(t.loan_id) ?? 0) + amt);
      });
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekEnd.getDate() + 7);
      const inWeek = (d: Date) => dayKey(d) >= weekStart.getTime() && dayKey(d) < weekEnd.getTime();

      const entries: DueEntry[] = [];
      /** Earlier installments folded into this week's entry, keyed by that entry's date.
       * Until that day arrives they still show under "missed earlier". */
      const folded: { foldDate: Date; entry: DueEntry }[] = [];

      (loansRes.data ?? []).forEach((l: any) => {
        const outstanding =
          Number(l.outstanding_principal || 0) +
          Number(l.outstanding_interest || 0) +
          Number(l.outstanding_penalty || 0);
        const closed = l.status === "closed";
        if (outstanding <= 0 && !closed) return;

        const app = appByLoan.get(l.id) ?? (l.loan_application_id ? appById.get(l.loan_application_id) : null);
        const loanType = app?.loan_type ?? "loan";
        const client = clientMap.get(l.client_id);
        const base = {
          loanId: l.id,
          clientId: l.client_id,
          clientName: client?.name ?? l.client_code,
          clientCode: client?.client_code ?? l.client_code,
          loanType,
          outstanding,
        };

        const now = loanInstallments(l, app);
        const k = now.findIndex((it) => inWeek(it.date));
        if (k <= 0) {
          for (const it of now) {
            entries.push({ ...base, amount: it.remaining, scheduled: it.scheduled, date: it.date });
          }
          return;
        }

        // Earlier installments still unpaid are added to this week's installment.
        // The carried amount is fixed as it stood on Monday, so paying it during
        // the week shows as paid rather than shrinking the schedule.
        const monday = loanInstallments(l, app, { paidSince: paidThisWeek.get(l.id) ?? 0 });
        const sum = (list: typeof now) => list.slice(0, k).reduce((s, it) => s + it.remaining, 0);
        const carriedMon = sum(monday);
        const carriedNow = Math.min(sum(now), carriedMon);
        now.forEach((it, i) => {
          if (i < k) {
            if (it.remaining > 0) {
              folded.push({
                foldDate: now[k].date,
                entry: { ...base, amount: it.remaining, scheduled: it.scheduled, date: it.date },
              });
            }
            return;
          }
          if (i === k) {
            entries.push({
              ...base,
              amount: it.remaining + carriedNow,
              scheduled: it.scheduled + carriedMon,
              carried: carriedMon > 0.009 ? carriedMon : undefined,
              date: it.date,
            });
          } else {
            entries.push({ ...base, amount: it.remaining, scheduled: it.scheduled, date: it.date });
          }
        });
      });

      const week: DayBucket[] = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(weekStart);
        d.setDate(d.getDate() + i);
        const dayEntries = entries
          .filter((e) => dayKey(e.date) === dayKey(d))
          .sort((a, b) => b.amount - a.amount || b.scheduled - a.scheduled);
        const expected = dayEntries.reduce((s, e) => s + e.scheduled, 0);
        const left = dayEntries.reduce((s, e) => s + e.amount, 0);
        return { date: d, entries: dayEntries, expected, left, collected: Math.max(0, expected - left) };
      });

      const today = dayKey(new Date());
      const unpaid = entries.filter((e) => e.amount > 0);
      const dueToday = unpaid
        .filter((e) => dayKey(e.date) === today)
        .sort((a, b) => b.amount - a.amount);

      const overdue = unpaid
        .filter((e) => dayKey(e.date) < today)
        .concat(folded.filter((f) => dayKey(f.foldDate) > today).map((f) => f.entry))
        .sort((a, b) => a.date.getTime() - b.date.getTime());

      return { week, weekStart, dueToday, overdue };
    },
  });
}
