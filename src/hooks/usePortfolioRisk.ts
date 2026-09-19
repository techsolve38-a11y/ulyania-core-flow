import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { computePortfolioRisk, effectiveArrearsDueDate, type PortfolioRisk } from "@/lib/arrears";

/**
 * Portfolio-at-risk metrics (PAR 7 / 30 / 90) and arrears aging buckets.
 *
 * Aging uses the oldest unpaid weekly installment (for weekly products) or the
 * loan due date — so arrears reflect missed weekly repayments, not just loans
 * that have run past their final due date.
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
      const aged = (loansRes.data ?? []).map((l: any) => {
        const app = appByLoan.get(l.id) ?? (l.loan_application_id ? appById.get(l.loan_application_id) : null);
        return { ...l, due_date: effectiveArrearsDueDate(l, app, now) };
      });

      return computePortfolioRisk(aged, now);
    },
  });
}
