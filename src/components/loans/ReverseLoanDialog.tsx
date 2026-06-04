import { useEffect, useState } from "react";
import { Undo2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface ReverseLoanDialogProps {
  loanId: string;
  clientCode?: string | null;
}

export function ReverseLoanDialog({ loanId, clientCode }: ReverseLoanDialogProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState<{
    disbursed: number;
    repayments: number;
    refund: number;
  } | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("transactions")
        .select("debit, credit")
        .eq("loan_id", loanId)
        .is("reversal_of", null);
      if (cancelled) return;
      const disbursed = (data ?? []).reduce((s, r: any) => s + Number(r.debit ?? 0), 0);
      const repayments = (data ?? []).reduce((s, r: any) => s + Number(r.credit ?? 0), 0);
      setPreview({ disbursed, repayments, refund: repayments });
    })();
    return () => {
      cancelled = true;
    };
  }, [open, loanId]);

  const submit = async () => {
    if (reason.trim().length < 10) {
      toast.error("Reason must be at least 10 characters");
      return;
    }
    setSubmitting(true);
    const { error } = await supabase.rpc("reverse_loan", {
      _loan_id: loanId,
      _reason: reason.trim(),
    });
    setSubmitting(false);
    if (error) {
      toast.error(error.message || "Failed to reverse loan");
      return;
    }
    toast.success("Loan reversed");
    queryClient.invalidateQueries({ queryKey: ["loans"] });
    queryClient.invalidateQueries({ queryKey: ["loan-detail", loanId] });
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    setOpen(false);
    setReason("");
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
        onClick={() => setOpen(true)}
      >
        <Undo2 className="w-4 h-4 mr-2" />
        Reverse loan
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reverse loan {clientCode ?? ""}</DialogTitle>
            <DialogDescription>
              Posts offsetting ledger entries that cancel the disbursement and every
              repayment received. Any amount the client paid will be refunded.
              Original entries are kept for audit.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-md border border-border bg-muted/30 p-3 text-sm space-y-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Disbursement to reverse</span>
              <span className="font-medium">
                KES {(preview?.disbursed ?? 0).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Repayments received</span>
              <span className="font-medium">
                KES {(preview?.repayments ?? 0).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-1 mt-1">
              <span>Refund to client</span>
              <span className="font-semibold">
                KES {(preview?.refund ?? 0).toLocaleString()}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="reversal-reason">Reason (required)</Label>
            <Textarea
              id="reversal-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this loan is being reversed (min 10 characters)"
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              onClick={submit}
              disabled={submitting || reason.trim().length < 10}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {submitting ? "Reversing..." : "Confirm reversal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
