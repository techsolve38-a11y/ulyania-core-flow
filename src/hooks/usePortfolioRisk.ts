import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { computePortfolioRisk, type PortfolioRisk } from "@/lib/arrears";

/**
 * Portfolio-at-risk metrics (PAR 7 / 30 / 90) and arrears aging buckets,
 * derived from the same loan balances the rest of the app uses.
 */
export function usePortfolioRisk() {
  return useQuery<PortfolioRisk>({
    queryKey: ["dashboard", "portfolio-risk"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("loans")
        .select("status, due_date, outstanding_principal, outstanding_interest, outstanding_penalty")
        .in("status", ["active", "overdue"]);
      if (error) throw error;
      return computePortfolioRisk(data ?? []);
    },
  });
}
