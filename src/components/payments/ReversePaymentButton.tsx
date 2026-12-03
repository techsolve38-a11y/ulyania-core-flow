import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props {
  transactionId: string;
  amount: number;
  description?: string | null;
}

/** Admin-only: undo one recorded payment (loan balance, fees and held credit are put back). */
export function ReversePaymentButton({ transactionId, amount, description }: Props) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const reverse = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc("reverse_payment", { _transaction_id: transactionId, _reason: reason.trim() });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    const r = data as unknown as { loan_status?: string | null };
    toast.success(`Payment of KES ${amount.toLocaleString()} reversed${r?.loan_status ? ` — loan is now ${r.loan_status}` : ""}`);
    setOpen(false);
    setReason("");
    queryClient.invalidateQueries();
  };

  return (
    <>
      <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-destructive" onClick={() => setOpen(true)}>
        <Undo2 className="w-3.5 h-3.5 mr-1" /> Reverse
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reverse payment of KES {amount.toLocaleString()}?</DialogTitle>
            <DialogDescription>
              The loan balance goes back to what it was before this payment (a loan it closed is reopened), and any
              fees or credit taken from it are undone. The payment stays in the records marked “Reversed”, and its
              M-Pesa code can be posted again to the right client.
            </DialogDescription>
          </DialogHeader>
          {description && <p className="text-xs text-muted-foreground line-clamp-2">{description}</p>}
          <div className="space-y-2">
            <Label htmlFor={`rev-${transactionId}`}>Reason</Label>
            <Textarea
              id={`rev-${transactionId}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Posted to the wrong client / entered twice"
              className="min-h-[70px]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={reverse} disabled={busy || reason.trim().length < 5}>
              {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Reverse payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
