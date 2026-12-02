import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const VIA: Record<string, string> = {
  before_payout: "paid before payout",
  assumed_before_payout: "paid before payout",
  deducted_at_payout: "deducted from payout",
  prepaid: "from an earlier overpayment",
  overpayment: "taken from overpayment",
  waived: "waived",
};

/** Registration / processing fees for a disbursed loan and whether they're paid. */
export function LoanFeesStatus({ loanId }: { loanId: string }) {
  const { data: fees } = useQuery({
    queryKey: ["loan-fees", loanId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("loan_fees")
        .select("kind, amount_due, amount_paid, paid_via")
        .eq("loan_id", loanId)
        .order("kind", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  if (!fees || fees.length === 0) return null;
  return (
    <div className="space-y-0.5 mt-1">
      {fees.map((f) => {
        const due = Number(f.amount_due), paid = Number(f.amount_paid);
        const how = (f.paid_via ?? "").split("+").map((v) => VIA[v] ?? v).filter(Boolean).join(" + ");
        return (
          <p key={f.kind} className="text-xs">
            <span className="text-muted-foreground">{f.kind === "registration" ? "Registration" : "Processing"} {due.toLocaleString()}: </span>
            {paid >= due - 0.009 ? (
              <span className="text-success">{how || "paid"}</span>
            ) : (
              <span className="text-warning">
                {paid > 0 ? `${paid.toLocaleString()} paid, ` : ""}{(due - paid).toLocaleString()} unpaid — taken from next overpayment
              </span>
            )}
          </p>
        );
      })}
    </div>
  );
}
