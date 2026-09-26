import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Held overpayment credit and unused prepaid processing fee for a client. */
export function useClientCredit(clientId?: string | null) {
  const q = useQuery({
    queryKey: ["client-credit", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_credits")
        .select("kind, amount, applied_loan_id")
        .eq("client_id", clientId!);
      if (error) throw error;
      let credit = 0;
      let feePrepaid = 0;
      for (const r of data || []) {
        if (r.kind === "credit") credit += Number(r.amount || 0);
        else if (r.kind === "fee_prepaid" && !r.applied_loan_id) feePrepaid += Number(r.amount || 0);
      }
      return { credit: Math.max(0, credit), feePrepaid };
    },
  });
  return { credit: q.data?.credit ?? 0, feePrepaid: q.data?.feePrepaid ?? 0 };
}
