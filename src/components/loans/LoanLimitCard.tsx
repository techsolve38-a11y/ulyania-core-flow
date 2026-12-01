import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Gauge, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { explainLimit, kes, useClientLoanLimit } from "@/hooks/useLoanLimit";

interface Props {
  clientId: string;
  isAdmin: boolean;
}

export function LoanLimitCard({ clientId, isAdmin }: Props) {
  const queryClient = useQueryClient();
  const { data: limit, isLoading } = useClientLoanLimit(clientId);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (clear: boolean) => {
    const value = clear ? null : Number(amount);
    if (!clear && (!amount || isNaN(value!) || value! < 0)) {
      toast.error("Enter a valid amount");
      return;
    }
    if (!clear && reason.trim().length < 10) {
      toast.error("Give a reason of at least 10 characters");
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc("set_client_loan_limit", {
      _client_id: clientId,
      _limit: value as number,
      _reason: clear ? null as unknown as string : reason.trim(),
    });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(clear ? "Limit reset to automatic" : "Loan limit updated");
    setOpen(false);
    queryClient.invalidateQueries({ queryKey: ["client-loan-limit", clientId] });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gauge className="w-5 h-5" />
          Loan Limit
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading || !limit ? (
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        ) : (
          <>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-semibold">{kes(limit.limit)}</span>
              {limit.override != null ? (
                <Badge variant="secondary">Set by admin</Badge>
              ) : (
                <Badge variant="outline">Automatic</Badge>
              )}
            </div>
            {limit.override != null && (
              <p className="text-xs text-muted-foreground">
                Override: “{limit.override_reason}”. Automatic limit would be {kes(limit.auto_limit)}.
              </p>
            )}
            <p className="text-xs text-muted-foreground">{explainLimit(limit)}</p>
            {limit.loans?.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-primary">How each loan counted</summary>
                <div className="mt-2 rounded-md border divide-y">
                  {limit.loans.map((l) => (
                    <div key={l.loan_id} className="flex items-center justify-between gap-2 px-2 py-1.5">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {kes(l.principal)} · {new Date(l.disbursed_at).toLocaleDateString()}
                        </p>
                        <p className="text-muted-foreground">
                          {l.restructured
                            ? "Restructured"
                            : [
                                l.early && `${l.early} early`,
                                l.on_time && `${l.on_time} on time`,
                                l.late && `${l.late} late`,
                                l.not_due && `${l.not_due} not due yet`,
                              ].filter(Boolean).join(" · ") || "No installments due yet"}
                          {!l.restructured && l.raw_change > l.change && ` (capped)`}
                        </p>
                      </div>
                      <span className={l.change > 0 ? "text-success font-medium" : l.change < 0 ? "text-destructive font-medium" : "text-muted-foreground"}>
                        {l.change > 0 ? "+" : ""}{l.change ? kes(l.change).replace("KES ", "") : "0"}
                      </span>
                    </div>
                  ))}
                </div>
                {!limit.unlocked && limit.earned > 0 && (
                  <p className="mt-1 text-muted-foreground">Increases are added once {limit.rules?.unlockAfterLoans ?? 3} loans are repaid.</p>
                )}
              </details>
            )}
            {isAdmin && (
              <Button variant="outline" size="sm" onClick={() => {
                setAmount(String(limit.override ?? limit.auto_limit));
                setReason(limit.override_reason ?? "");
                setOpen(true);
              }}>
                Change limit
              </Button>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change loan limit</DialogTitle>
            <DialogDescription>
              Overrides the automatic limit for this client until you reset it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="limit-amount">Limit (KES)</Label>
              <Input id="limit-amount" type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="limit-reason">Reason</Label>
              <Textarea id="limit-reason" value={reason} onChange={(e) => setReason(e.target.value)}
                placeholder="Why this client gets a different limit" className="min-h-[70px]" />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            {limit?.override != null && (
              <Button variant="outline" onClick={() => save(true)} disabled={saving}>Reset to automatic</Button>
            )}
            <Button onClick={() => save(false)} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
