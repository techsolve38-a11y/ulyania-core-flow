import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface DueEntry {
  loanId: string;
  clientId: string;
  clientName: string;
  clientCode: string;
  loanType: string;
  amount: number;
  outstanding: number;
  date: Date;
}

export interface DayBucket {
  date: Date;
  entries: DueEntry[];
  expected: number;
  collected: number;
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
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekEnd.getDate() + 7);

      const [loansRes, clientsRes, appsRes, txRes] = await Promise.all([
        supabase
          .from("loans")
          .select(
            "id, client_id, client_code, total_due, outstanding_principal, outstanding_interest, outstanding_penalty, disbursed_at, due_date, status, loan_application_id",
          )
          .in("status", ["active", "overdue"]),
        supabase.from("clients").select("id, name, client_code"),
        supabase.from("loan_applications").select("id, disbursed_loan_id, duration_weeks, loan_type"),
        supabase
          .from("transactions")
          .select("credit, transaction_date, match_status")
          .eq("match_status", "posted")
          .gte("transaction_date", weekStart.toISOString())
          .lt("transaction_date", weekEnd.toISOString()),
      ]);

      for (const result of [loansRes, clientsRes, appsRes, txRes]) {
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
        if (outstanding <= 0) return;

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

        const isSalary = String(loanType).toLowerCase().includes("salary");
        const weeks = Number(app?.duration_weeks ?? 0);

        if (isSalary || !l.disbursed_at || weeks <= 0) {
          if (l.due_date) entries.push({ ...base, amount: Number(l.total_due || 0), date: new Date(l.due_date) });
          return;
        }

        // Only schedule weeks the client has NOT yet fully repaid: payments are
        // applied to the earliest installments first, so skip covered weeks and
        // show the remaining part of a partly-paid week.
        const penalty = Number(l.outstanding_penalty || 0);
        const baseDue = Math.max(0, Number(l.total_due || 0) - penalty);
        const installment = baseDue / weeks;
        const baseOutstanding =
          Number(l.outstanding_principal || 0) + Number(l.outstanding_interest || 0);
        let paidPool = Math.max(0, baseDue - baseOutstanding);
        const start = new Date(l.disbursed_at);
        for (let i = 1; i <= weeks; i++) {
          const applied = Math.min(paidPool, installment);
          paidPool -= applied;
          const remaining = installment - applied;
          if (remaining <= 0.009) continue; // week already fully repaid
          const d = new Date(start);
          d.setDate(d.getDate() + i * 7);
          entries.push({ ...base, amount: remaining, date: d });
        }
      });

      const collectedByDay = new Map<number, number>();
      (txRes.data ?? []).forEach((t: any) => {
        const k = dayKey(new Date(t.transaction_date));
        collectedByDay.set(k, (collectedByDay.get(k) ?? 0) + Number(t.credit || 0));
      });

      const week: DayBucket[] = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(weekStart);
        d.setDate(d.getDate() + i);
        const dayEntries = entries.filter((e) => dayKey(e.date) === dayKey(d));
        return {
          date: d,
          entries: dayEntries,
          expected: dayEntries.reduce((s, e) => s + e.amount, 0),
          collected: collectedByDay.get(dayKey(d)) ?? 0,
        };
      });

      const today = dayKey(new Date());
      const dueToday = entries
        .filter((e) => dayKey(e.date) === today)
        .sort((a, b) => b.amount - a.amount);

      const overdue = entries
        .filter((e) => dayKey(e.date) < today)
        .sort((a, b) => a.date.getTime() - b.date.getTime());

      return { week, weekStart, dueToday, overdue };
    },
  });
}
