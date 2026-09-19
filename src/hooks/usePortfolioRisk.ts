import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { computePortfolioRisk, daysOverdue, loanOutstanding, type PortfolioRisk } from "@/lib/arrears";

/**
 * Portfolio-at-risk metrics (PAR 7 / 30 / 90) and arrears aging buckets.
 *
 * Aging uses the oldest unpaid weekly installment (for weekly products) or the
 * loan due date, whichever is further in the past — so arrears reflect missed
 * weekly repayments, not just a loan that has run past its final due date.
 */
export function usePortfolioRisk() {
  return useQuery<PortfolioRisk>({
    queryKey: ["dashboard", "portfolio-risk"],
    queryFn: async () => {
      const [loansRes, appsRes] = await Promise.all([
        supabase
          .from("loans")
          .select(
            "id, status, due_date, total_due, disbursed_at, loan_application_id, outstanding_principal, outstanding_interest, outstanding_penalty",
          )
          .in("status", ["active", "overdue"]),
        supabase.from("loan_applications").select("id, disbursed_loan_id, duration_weeks, loan_type"),
      ]);
      if (loansRes.error) throw loansRes.error;
      if (appsRes.error) throw appsRes.error;

      const appByLoan = new Map<string, any>();
      const appById = new Map<string, any>();
      (appsRes.data ?? []).forEach((a: any) => {
        if (a.disbursed_loan_id) appByLoan.set(a.disbursed_loan_id, a);
        appById.set(a.id, a);
      });

      const now = new Date();
      const withEffectiveDueDate = (loansRes.data ?? []).map((l: any) => {
        const app = appByLoan.get(l.id) ?? (l.loan_application_id ? appById.get(l.loan_application_id) : null);
        const weeks = Number(app?.duration_weeks ?? 0);
        const isSalary = String(app?.loan_type ?? "").toLowerCase().includes("salary");
        let effective = l.due_date ? new Date(l.due_date) : null;

        if (!isSalary && weeks > 0 && l.disbursed_at) {
          const totalDue = Number(l.total_due || 0);
          const installment = totalDue / weeks;
          const paid = Math.max(0, totalDue - loanOutstanding(l));
          const covered = installment > 0 ? Math.floor(paid / installment + 1e-9) : 0;
          if (covered < weeks) {
            const next = new Date(l.disbursed_at);
            next.setDate(next.getDate() + (covered + 1) * 7);
            if (!effective || next.getTime() < effective.getTime()) {
              if (next.getTime() < now.getTime()) effective = next;
            }
          }
        }

        return { ...l, due_date: effective ? effective.toISOString() : l.due_date };
      });

      return computePortfolioRisk(withEffectiveDueDate, now);
    },
  });
}

export { daysOverdue };
