import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface OutstandingLoan {
  id: string;
  client_code: string;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
  due_date: string | null;
  status: string;
}

/**
 * Loans for a client that are still active/overdue with a remaining balance.
 * Used to prevent issuing a second loan while one is outstanding.
 */
export function useClientOutstandingLoans(clientId?: string | null, excludeLoanId?: string | null) {
  const query = useQuery({
    queryKey: ["client-outstanding-loans", clientId, excludeLoanId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("loans")
        .select("id, client_code, outstanding_principal, outstanding_interest, outstanding_penalty, due_date, status")
        .eq("client_id", clientId!)
        .in("status", ["active", "overdue"]);
      if (error) throw error;
      return (data || []).filter(
        (l) =>
          l.id !== excludeLoanId &&
          (Number(l.outstanding_principal || 0) +
            Number(l.outstanding_interest || 0) +
            Number(l.outstanding_penalty || 0)) > 0,
      ) as OutstandingLoan[];
    },
  });

  const loans = query.data ?? [];
  const totalOutstanding = loans.reduce(
    (sum, l) =>
      sum +
      Number(l.outstanding_principal || 0) +
      Number(l.outstanding_interest || 0) +
      Number(l.outstanding_penalty || 0),
    0,
  );

  return {
    loans,
    hasOutstanding: loans.length > 0,
    totalOutstanding,
    isLoading: query.isLoading,
  };
}

export function outstandingWarningText(loans: OutstandingLoan[], total: number) {
  if (loans.length === 0) return "";
  const due = loans[0].due_date ? new Date(loans[0].due_date).toLocaleDateString() : "no due date";
  return `This client still has ${loans.length > 1 ? `${loans.length} active loans` : "an active loan"} — KES ${total.toLocaleString()} outstanding, due ${due}.`;
}
