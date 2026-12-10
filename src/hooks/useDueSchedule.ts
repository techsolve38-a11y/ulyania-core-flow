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

      const [loansRes, clientsRes, appsRes] = await Promise.all([
        supabase
          .from("loans")
          .select(
            "id, client_id, client_code, total_due, outstanding_principal, outstanding_interest, outstanding_penalty, disbursed_at, due_date, status, loan_application_id",
          )
          // Unpaid loans, plus loans repaid in full that still had installments this week or later.
          .or(`status.in.(active,overdue),and(status.eq.closed,due_date.gte.${weekStart.toISOString()})`),
        supabase.from("clients").select("id, name, client_code"),
        supabase.from("loan_applications").select("id, disbursed_loan_id, duration_weeks, loan_type"),
      ]);

      for (const result of [loansRes, clientsRes, appsRes]) {
        if (result.error) throw result.error;
      }
      const clientMap = new Map((clientsRes.data ?? []).map((c: any) => [c.id, c]));
      const appByLoan = new Map<string, any>();
      const appById = new Map<string, any>();
      (appsRes.data ?? []).forEach((a: any) => {
        if (a.disbursed_loan_id) appByLoan.set(a.disbursed_loan_id, a);
        appById.set(a.id, a);
      });

      const entries: DueEntry[] = [];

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

        for (const it of loanInstallments(l, app)) {
          entries.push({ ...base, amount: it.remaining, scheduled: it.scheduled, date: it.date });
        }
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
        .sort((a, b) => a.date.getTime() - b.date.getTime());

      return { week, weekStart, dueToday, overdue };
    },
  });
}
