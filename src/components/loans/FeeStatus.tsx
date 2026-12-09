import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export interface FeesDue {
  is_new: boolean;
  registration: number;
  processing: number;
  prepaid: number;
  to_pay: number;
  paid_items: { amount: number; at: string; ref: string | null; reason: string | null }[];
}

const kes = (n: number) => `KES ${Math.round(Number(n)).toLocaleString("en-KE")}`;

/** Fees the client owes before their next payout, and what they've already paid toward them. */
export function useFeesDue(clientId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["fees-due-before-payout", clientId],
    enabled: enabled && !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("client_fees_due_before_payout", { _client_id: clientId! });
      if (error) throw error;
      return data as unknown as FeesDue;
    },
  });
}

/** Small badge for lists: "Fees paid" or "KES 400 fees due". */
export function FeeBadge({ fees }: { fees: FeesDue | undefined }) {
  if (!fees) return null;
  const left = Number(fees.to_pay);
  return left > 0 ? (
    <span className="inline-flex items-center rounded-full border border-warning/50 px-2 py-0.5 text-[10px] font-medium text-warning">
      {kes(left)} fees due
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-success/50 px-2 py-0.5 text-[10px] font-medium text-success">
      <CheckCircle2 className="w-3 h-3" /> Fees paid
    </span>
  );
}

/** Registration + processing fees, payments already made, and what's left. */
export function FeeBreakdown({ fees, title = "Fees for this loan", children }: { fees: FeesDue; title?: string; children?: ReactNode }) {
  const left = Number(fees.to_pay);
  return (
    <div className="rounded-md border p-3 space-y-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">{title}</p>
        {left > 0
          ? <span className="text-xs font-medium text-warning">{kes(left)} still to pay</span>
          : <span className="text-xs font-medium text-success flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Paid in full</span>}
      </div>
      <div className="text-xs space-y-0.5">
        {fees.is_new && (
          <p className="flex justify-between"><span className="text-muted-foreground">Registration (new client)</span><span>{kes(fees.registration)}</span></p>
        )}
        <p className="flex justify-between"><span className="text-muted-foreground">Processing</span><span>{kes(fees.processing)}</span></p>
        {(fees.paid_items ?? []).map((it, i) => (
          <p key={i} className="flex justify-between gap-2 text-success">
            <span>
              Paid {new Date(it.at).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" })}
              {it.ref ? ` · ${it.ref}` : ""}
            </span>
            <span>−{kes(it.amount)}</span>
          </p>
        ))}
        <p className="flex justify-between border-t pt-1 font-medium"><span>Still to pay</span><span>{kes(left)}</span></p>
      </div>
      {children}
    </div>
  );
}

/** Self-loading version for pages that only have the client id. */
export function FeeStatusCard({ clientId, title }: { clientId: string | null | undefined; title?: string }) {
  const { data, isLoading, error } = useFeesDue(clientId);
  if (!clientId) return null;
  if (isLoading) return <div className="rounded-md border p-3 text-xs text-muted-foreground">Checking fees…</div>;
  if (error || !data) return null;
  return <FeeBreakdown fees={data} title={title} />;
}
