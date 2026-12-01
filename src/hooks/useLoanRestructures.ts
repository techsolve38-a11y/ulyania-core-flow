import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface RestructureTerms {
  due_date: string | null;
  status?: string;
  total_due?: number;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
  balance: number;
  new_balance?: number;
  installments?: number;
}

export interface LoanRestructure {
  id: string;
  loan_id: string;
  client_id: string;
  status: "pending" | "approved" | "rejected";
  agreement_notes: string;
  new_due_date: string | null;
  penalty_waiver: number;
  restructure_fee: number;
  installments: { due_date: string; amount: number }[] | null;
  before_terms: RestructureTerms;
  after_terms: RestructureTerms | null;
  proposed_by: string | null;
  proposed_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  proposed_by_name?: string | null;
  reviewed_by_name?: string | null;
}

export interface InstallmentRow {
  seq: number;
  due_date: string;
  amount: number;
  paid: number;
  status: string;
}

async function withNames(rows: LoanRestructure[]): Promise<LoanRestructure[]> {
  const ids = Array.from(new Set(rows.flatMap((r) => [r.proposed_by, r.reviewed_by]).filter(Boolean))) as string[];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data } = await supabase.from("profiles").select("user_id, full_name").in("user_id", ids);
    (data ?? []).forEach((p) => p.full_name && names.set(p.user_id, p.full_name));
  }
  return rows.map((r) => ({
    ...r,
    proposed_by_name: r.proposed_by ? names.get(r.proposed_by) ?? null : null,
    reviewed_by_name: r.reviewed_by ? names.get(r.reviewed_by) ?? null : null,
  }));
}

export function useLoanRestructures(loanId?: string | null, enabled = true) {
  return useQuery({
    queryKey: ["loan-restructures", loanId],
    enabled: !!loanId && enabled,
    queryFn: async () => {
      const [{ data: rows, error }, { data: schedule, error: schedErr }] = await Promise.all([
        supabase.from("loan_restructures").select("*").eq("loan_id", loanId!).order("proposed_at", { ascending: false }),
        supabase.rpc("loan_installment_schedule", { _loan_id: loanId! }),
      ]);
      if (error) throw error;
      if (schedErr) throw schedErr;
      const restructures = await withNames((rows ?? []) as unknown as LoanRestructure[]);
      return {
        restructures,
        pending: restructures.find((r) => r.status === "pending") ?? null,
        schedule: ((schedule ?? []) as InstallmentRow[]).map((s) => ({ ...s, amount: Number(s.amount), paid: Number(s.paid) })),
      };
    },
  });
}

export function usePendingRestructures(enabled: boolean) {
  return useQuery({
    queryKey: ["pending-restructures"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("loan_restructures")
        .select("*, clients(name, client_code)")
        .eq("status", "pending")
        .order("proposed_at", { ascending: true });
      if (error) throw error;
      return withNames((data ?? []) as unknown as LoanRestructure[]) as Promise<
        (LoanRestructure & { clients: { name: string; client_code: string } | null })[]
      >;
    },
  });
}
