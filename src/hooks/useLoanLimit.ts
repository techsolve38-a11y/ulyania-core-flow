import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface LoanLimitRules {
  startingLimit: number;
  earlyBonus: number;        // per installment paid >= earlyDays before due
  onTimeBonus: number;       // per installment paid on time (or within lateGraceDays)
  latePenalty: number;       // per installment paid later than that (0 = earns nothing)
  earlyDays: number;
  lateGraceDays: number;
  shortfallTolerance: number; // KES short of an installment that still counts as paid
  perLoanCap: number;        // most one loan can raise the limit
  unlockAfterLoans: number;  // increases apply after this many repaid loans
  restructurePenalty: number;
  minLimit: number;
  maxLimit: number;
  neutralLateDays?: number;
}

export interface LoanLimitLoan {
  loan_id: string;
  disbursed_at: string;
  principal: number;
  status: string;
  restructured: boolean;
  installments: number;
  early: number;
  on_time: number;
  late: number;
  not_due: number;
  raw_change: number;
  change: number;
}

export interface ClientLoanLimit {
  limit: number;
  auto_limit: number;
  override: number | null;
  override_reason: string | null;
  override_at: string | null;
  repaid_loans: number;
  unlocked: boolean;
  earned: number;
  deducted: number;
  early_installments: number;
  on_time_installments: number;
  late_installments: number;
  restructured_loans: number;
  loans: LoanLimitLoan[];
  rules: LoanLimitRules;
}

export const DEFAULT_LOAN_LIMIT_RULES: LoanLimitRules = {
  startingLimit: 10000,
  earlyBonus: 2000,
  onTimeBonus: 1000,
  latePenalty: 0,
  earlyDays: 2,
  lateGraceDays: 1,
  shortfallTolerance: 100,
  perLoanCap: 4000,
  unlockAfterLoans: 3,
  restructurePenalty: 2000,
  minLimit: 5000,
  maxLimit: 50000,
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

/** Short explanation of how the automatic limit was worked out. */
export function explainLimit(l: ClientLoanLimit): string {
  const r = { ...DEFAULT_LOAN_LIMIT_RULES, ...l.rules };
  const parts = [`Starts at ${kes(r.startingLimit)}.`];
  if (l.unlocked) {
    if (l.earned) parts.push(`+${kes(l.earned)} earned from ${l.early_installments} early and ${l.on_time_installments} on-time installments.`);
  } else {
    parts.push(
      `Increases unlock after ${r.unlockAfterLoans} repaid loans (${l.repaid_loans} so far)` +
        (l.earned ? `; ${kes(l.earned)} earned so far will be added then.` : "."),
    );
  }
  if (l.deducted) parts.push(`−${kes(l.deducted)} for late or restructured loans.`);
  return parts.join(" ");
}
