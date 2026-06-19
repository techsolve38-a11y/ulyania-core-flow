import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface LoanLite {
  id: string;
  client_id: string | null;
  status: string;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
}

interface Props {
  loan: LoanLite;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onPosted: () => void;
}

export function AddManualRepaymentDialog({ loan, open, onOpenChange, onPosted }: Props) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setDate(today);
      setAmount("");
      setCode("");
      setNote("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const amt = Number(amount) || 0;
  const outstanding =
    Number(loan.outstanding_principal) +
    Number(loan.outstanding_interest) +
    Number(loan.outstanding_penalty);

  // Strict P → I → P allocation
  let remaining = amt;
  const aPenalty = Math.min(remaining, Number(loan.outstanding_penalty)); remaining -= aPenalty;
  const aInterest = Math.min(remaining, Number(loan.outstanding_interest)); remaining -= aInterest;
  const aPrincipal = Math.min(remaining, Number(loan.outstanding_principal)); remaining -= aPrincipal;
  const unallocated = Math.max(0, remaining);

  const handleSubmit = async () => {
    if (!loan.client_id) { toast.error("Loan has no client"); return; }
    if (amt <= 0) { toast.error("Enter a valid amount"); return; }
    if (amt > outstanding + 0.01) {
      toast.error(`Amount exceeds outstanding KES ${outstanding.toLocaleString()}`);
      return;
    }
    if (new Date(date) > new Date()) { toast.error("Date cannot be in the future"); return; }

    setSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();

      const desc = `Manual repayment${code ? ` — ${code}` : ""}${note ? ` (${note})` : ""}`;

      const { error: txErr } = await supabase.from("transactions").insert({
        transaction_date: new Date(date).toISOString(),
        description: desc,
        credit: amt,
        debit: 0,
        running_balance: 0,
        match_status: "posted",
        match_confidence: 1,
        match_reason: "Manual historical entry",
        client_id: loan.client_id,
        loan_id: loan.id,
        allocation: { penalty: aPenalty, interest: aInterest, principal: aPrincipal, unallocated },
        created_by: user?.id ?? null,
        posted_at: new Date().toISOString(),
        posted_by: user?.id ?? null,
      });
      if (txErr) throw txErr;

      const newPenalty = Math.max(0, Number(loan.outstanding_penalty) - aPenalty);
      const newInterest = Math.max(0, Number(loan.outstanding_interest) - aInterest);
      const newPrincipal = Math.max(0, Number(loan.outstanding_principal) - aPrincipal);
      const closed = newPenalty + newInterest + newPrincipal < 0.01;

      const { error: loanErr } = await supabase
        .from("loans")
        .update({
          outstanding_penalty: newPenalty,
          outstanding_interest: newInterest,
          outstanding_principal: newPrincipal,
          status: closed ? "closed" : loan.status,
        })
        .eq("id", loan.id);
      if (loanErr) throw loanErr;

      toast.success(closed ? "Repayment recorded — loan fully repaid 🎉" : "Repayment recorded");
      onPosted();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e.message || "Failed to record repayment");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add Repayment</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-xs text-muted-foreground">
            Outstanding: KES {outstanding.toLocaleString()} — allocation follows Penalty → Interest → Principal.
          </p>

          <div>
            <Label className="text-xs">Date</Label>
            <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </div>

          <div>
            <Label className="text-xs">Amount (KES)</Label>
            <Input
              type="number"
              inputMode="decimal"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
            />
          </div>

          <div>
            <Label className="text-xs">M-Pesa / Reference code (optional)</Label>
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. SGH7K8L9MN" />
          </div>

          <div>
            <Label className="text-xs">Note (optional)</Label>
            <Textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Historical cash payment — pre-system"
            />
          </div>

          {amt > 0 && (
            <div className="rounded-md border border-border p-2 text-xs space-y-1">
              <div className="flex justify-between"><span className="text-muted-foreground">Penalty</span><span>KES {aPenalty.toLocaleString()}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Interest</span><span>KES {aInterest.toLocaleString()}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Principal</span><span>KES {aPrincipal.toLocaleString()}</span></div>
              {unallocated > 0.01 && (
                <div className="flex justify-between text-warning"><span>Unallocated</span><span>KES {unallocated.toLocaleString()}</span></div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={submitting || amt <= 0}>
            {submitting && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            Record Repayment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
