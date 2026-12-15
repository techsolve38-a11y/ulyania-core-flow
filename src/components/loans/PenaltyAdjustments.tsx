import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";

const fmt = (n: number) => `KES ${Math.round(n).toLocaleString()}`;

/** Penalty taken off a loan (payment-day relief, or penalties charged after the loan was
 * already repaid), with a re-check button for admin / back office. */
export function PenaltyAdjustments({
  loanId,
  canModify,
  isOpen,
  penalty,
}: {
  loanId: string;
  canModify: boolean;
  /** Loan is active or overdue */
  isOpen: boolean;
  penalty: number;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const { data: rows = [] } = useQuery({
    queryKey: ["penalty-adjustments", loanId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("penalty_adjustments")
        .select("id, adjust_date, kind, amount, credited, half_off, note, undone_at")
        .eq("loan_id", loanId)
        .order("adjust_date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const recheck = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("recheck_loan_penalties", { _loan_id: loanId });
      if (error) throw error;
      const removed = Number(data || 0);
      if (removed > 0) toast.success(`${fmt(removed)} of penalties removed: the loan had already been repaid.`);
      else toast.info("No wrong penalties found. The payments don't show this loan was repaid earlier.");
      queryClient.invalidateQueries({ queryKey: ["penalty-adjustments", loanId] });
      queryClient.invalidateQueries({ queryKey: ["loan-detail", loanId] });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not re-check penalties");
    } finally {
      setBusy(false);
    }
  };

  const showRecheck = canModify && isOpen && penalty > 0;
  if (rows.length === 0 && !showRecheck) return null;

  const active = rows.filter((r: any) => !r.undone_at);
  const total = active.reduce((s: number, r: any) => s + Number(r.amount || 0), 0);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Penalty relief</CardTitle>
        {showRecheck && (
          <Button size="sm" variant="outline" onClick={recheck} disabled={busy}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${busy ? "animate-spin" : ""}`} />
            Re-check penalties
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">
          On a day the client pays, no penalty is charged for that day and half the daily rate is taken off. If payments
          show the loan was already repaid, the penalties charged after that are removed.
        </p>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No penalty relief on this loan yet.</p>
        ) : (
          <>
            <div className="divide-y divide-border">
              {rows.map((r: any) => (
                <div key={r.id} className="py-2 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">
                        {new Date(r.adjust_date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                      </span>
                      <Badge variant="secondary" className="text-[11px]">
                        {r.kind === "payment_day" ? "Paid that day" : "Already repaid"}
                      </Badge>
                      {r.undone_at && <Badge variant="outline" className="text-[11px]">Undone (payment reversed)</Badge>}
                    </div>
                    {r.note && <p className="text-xs text-muted-foreground mt-0.5">{r.note}</p>}
                    {Number(r.credited) > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {fmt(Number(r.credited))} that had been paid as penalty was moved to the loan balance.
                      </p>
                    )}
                  </div>
                  <span className={`text-sm font-semibold shrink-0 ${r.undone_at ? "line-through text-muted-foreground" : "text-success"}`}>
                    −{fmt(Number(r.amount))}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground text-right">Total taken off: {fmt(total)}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
