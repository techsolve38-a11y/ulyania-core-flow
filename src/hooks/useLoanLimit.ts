import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface LoanLimitRules {
  startingLimit: number;
  stepUp: number;
  stepDown: number;
  minLimit: number;
  maxLimit: number;
  graceDays: number;
}

export interface ClientLoanLimit {
  limit: number;
  auto_limit: number;
  override: number | null;
  override_reason: string | null;
  override_at: string | null;
  on_time_loans: number;
  late_loans: number;
  restructured_loans: number;
  rules: LoanLimitRules;
}

export const DEFAULT_LOAN_LIMIT_RULES: LoanLimitRules = {
  startingLimit: 10000,
  stepUp: 2000,
  stepDown: 2000,
  minLimit: 5000,
  maxLimit: 50000,
  graceDays: 3,
};

export async function fetchClientLoanLimit(clientId: string): Promise<ClientLoanLimit | null> {
  const { data, error } = await supabase.rpc("client_loan_limit", { _client_id: clientId });
  if (error) throw error;
  return (data as unknown as ClientLoanLimit) ?? null;
}

export function useClientLoanLimit(clientId?: string | null) {
  return useQuery({
    queryKey: ["client-loan-limit", clientId],
    queryFn: () => fetchClientLoanLimit(clientId!),
    enabled: !!clientId,
  });
}

export const kes = (n: number | null | undefined) =>
  `KES ${Number(n || 0).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;

/** One-line explanation of how the automatic limit was worked out. */
export function explainLimit(l: ClientLoanLimit): string {
  const r = l.rules;
  const parts = [`Starts at ${kes(r.startingLimit)}`];
  if (l.on_time_loans) parts.push(`+${kes(r.stepUp)} × ${l.on_time_loans} repaid on time`);
  if (l.late_loans) parts.push(`−${kes(r.stepDown)} × ${l.late_loans} repaid late`);
  if (l.restructured_loans) parts.push(`−${kes(r.stepDown)} × ${l.restructured_loans} restructured`);
  return `${parts.join(", ")} (min ${kes(r.minLimit)}, max ${kes(r.maxLimit)}).`;
}
