import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  arrearsAmount,
  arrearsBucket,
  computePortfolioRisk,
  daysOverdue,
  effectiveArrearsDueDate,
  loanOutstanding,
  type ArrearsBucket,
  type PortfolioRisk,
} from "@/lib/arrears";

export interface ArrearsLoanDetail {
  id: string;
  clientName: string;
  clientCode: string;
  days: number;
  /** Missed repayments + penalties (the amount actually in arrears). */
  arrears: number;
  penalty: number;
  outstanding: number;
  bucket: ArrearsBucket;
}

export type PortfolioRiskResult = PortfolioRisk & { details: ArrearsLoanDetail[] };

/**
 * Portfolio-at-risk metrics (PAR 7 / 30 / 90), arrears aging buckets, and the
 * per-loan detail behind each bucket (who, how much, how many days late).
 *
 * Aging uses the oldest unpaid weekly installment (for weekly products) or the
 * loan due date — so arrears reflect missed weekly repayments, not just loans
 * that have run past their final due date.
 */
export function usePortfolioRisk() {
  return useQuery<PortfolioRiskResult>({
    queryKey: ["dashboard", "portfolio-risk"],
    queryFn: async () => {
      const [loansRes, appsRes, clientsRes] = await Promise.all([
        supabase
          .from("loans")
          .select(
            "id, client_id, client_code, status, due_date, total_due, disbursed_at, loan_application_id, outstanding_principal, outstanding_interest, outstanding_penalty",
          )
          .in("status", ["active", "overdue"]),
        supabase.from("loan_applications").select("id, disbursed_loan_id, duration_weeks, loan_type"),
        supabase.from("clients").select("id, name, client_code"),
      ]);
      if (loansRes.error) throw loansRes.error;
      if (appsRes.error) throw appsRes.error;
      if (clientsRes.error) throw clientsRes.error;

      const appByLoan = new Map<string, any>();
      const appById = new Map<string, any>();
      (appsRes.data ?? []).forEach((a: any) => {
        if (a.disbursed_loan_id) appByLoan.set(a.disbursed_loan_id, a);
        appById.set(a.id, a);
      });
      const clientById = new Map<string, any>();
      (clientsRes.data ?? []).forEach((c: any) => clientById.set(c.id, c));

      const now = new Date();
      const aged = (loansRes.data ?? []).map((l: any) => {
        const app = appByLoan.get(l.id) ?? (l.loan_application_id ? appById.get(l.loan_application_id) : null);
        return {
          ...l,
          due_date: effectiveArrearsDueDate(l, app, now),
          arrears_amount: arrearsAmount(l, app, now),
        };
      });

      const risk = computePortfolioRisk(aged, now);

      const details: ArrearsLoanDetail[] = aged
        .filter((l: any) => loanOutstanding(l) > 0)
        .map((l: any) => {
          const days = daysOverdue(l.due_date, now);
          const client = l.client_id ? clientById.get(l.client_id) : null;
          return {
            id: l.id,
            clientName: client?.name ?? "Unknown client",
            clientCode: l.client_code ?? client?.client_code ?? "",
            days,
            arrears: Number(l.arrears_amount || 0),
            penalty: Number(l.outstanding_penalty || 0),
            outstanding: loanOutstanding(l),
            bucket: arrearsBucket(days),
          };
        })
        .sort((a, b) => b.days - a.days);

      return { ...risk, details };
    },
  });
}
