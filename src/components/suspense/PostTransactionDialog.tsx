import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface TxLite {
  id: string;
  credit: number | null;
  description: string | null;
  client_id: string | null;
  loan_id: string | null;
  allocation: { penalty: number; interest: number; principal: number; unallocated: number } | null;
}

interface ClientOpt { id: string; name: string; client_code: string; }
interface LoanOpt {
  id: string;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
  status: string;
  due_date: string | null;
}

interface Props {
  transaction: TxLite;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPosted: () => void;
}

export function PostTransactionDialog({ transaction, open, onOpenChange, onPosted }: Props) {
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [clientId, setClientId] = useState<string | null>(transaction.client_id);
  const [loans, setLoans] = useState<LoanOpt[]>([]);
  const [loanId, setLoanId] = useState<string | null>(transaction.loan_id);
  const [allocation, setAllocation] = useState({
    penalty: transaction.allocation?.penalty ?? 0,
    interest: transaction.allocation?.interest ?? 0,
    principal: transaction.allocation?.principal ?? 0,
  });
  const [submitting, setSubmitting] = useState(false);
  const amount = Number(transaction.credit || 0);

  // Load clients (light list) for picker
  useEffect(() => {
    supabase.from("clients").select("id, name, client_code").order("name").then(({ data }) => {
      setClients((data || []) as ClientOpt[]);
    });
  }, []);

  // Load loans whenever client changes
  useEffect(() => {
    if (!clientId) { setLoans([]); return; }
    supabase.from("loans")
      .select("id, outstanding_principal, outstanding_interest, outstanding_penalty, status, due_date")
      .eq("client_id", clientId)
      .in("status", ["active", "overdue"])
      .order("due_date", { ascending: true })
      .then(({ data }) => {
        const list = (data || []) as LoanOpt[];
        setLoans(list);
        if (!loanId && list.length === 1) setLoanId(list[0].id);
      });
  }, [clientId]);

  // Re-suggest allocation when loan changes (if user hasn't overridden yet for this loan)
  useEffect(() => {
    const loan = loans.find((l) => l.id === loanId);
    if (!loan) return;
    let remaining = amount;
    const penalty = Math.min(remaining, Number(loan.outstanding_penalty)); remaining -= penalty;
    const interest = Math.min(remaining, Number(loan.outstanding_interest)); remaining -= interest;
    const principal = Math.min(remaining, Number(loan.outstanding_principal));
    setAllocation({ penalty, interest, principal });
  }, [loanId]);

  const totalAlloc = allocation.penalty + allocation.interest + allocation.principal;
  const unallocated = amount - totalAlloc;

  const handlePost = async () => {
    if (!clientId || !loanId) { toast.error("Select a client and loan"); return; }
    if (totalAlloc > amount + 0.01) { toast.error("Allocation exceeds amount"); return; }
    const loan = loans.find((l) => l.id === loanId);
    if (!loan) return;

    setSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();

      const newPenalty = Math.max(0, Number(loan.outstanding_penalty) - allocation.penalty);
      const newInterest = Math.max(0, Number(loan.outstanding_interest) - allocation.interest);
      const newPrincipal = Math.max(0, Number(loan.outstanding_principal) - allocation.principal);
      const closed = newPenalty + newInterest + newPrincipal < 0.01;

      const { error: loanErr } = await supabase
        .from("loans")
        .update({
          outstanding_penalty: newPenalty,
          outstanding_interest: newInterest,
          outstanding_principal: newPrincipal,
          status: closed ? "closed" : loan.status,
        })
        .eq("id", loanId);
      if (loanErr) throw loanErr;

      const { error: txErr } = await supabase
        .from("transactions")
        .update({
          client_id: clientId,
          loan_id: loanId,
          match_status: "posted",
          allocation: { ...allocation, unallocated },
          posted_at: new Date().toISOString(),
          posted_by: user?.id ?? null,
        })
        .eq("id", transaction.id);
      if (txErr) throw txErr;

      toast.success(closed ? "Posted — loan fully repaid 🎉" : "Posted to loan");
      onPosted();
    } catch (e: any) {
      toast.error(e.message || "Failed to post");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Post Transaction — KES {amount.toLocaleString()}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-xs text-muted-foreground">{transaction.description}</p>

          <div>
            <Label className="text-xs">Client</Label>
            <Select value={clientId || ""} onValueChange={(v) => { setClientId(v); setLoanId(null); }}>
              <SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger>
              <SelectContent>
                {clients.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name} ({c.client_code})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-xs">Loan</Label>
            <Select value={loanId || ""} onValueChange={setLoanId} disabled={!clientId}>
              <SelectTrigger><SelectValue placeholder={loans.length ? "Select loan" : "No active loans"} /></SelectTrigger>
              <SelectContent>
                {loans.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.status} • outstanding KES {(Number(l.outstanding_penalty) + Number(l.outstanding_interest) + Number(l.outstanding_principal)).toLocaleString()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label className="text-xs">Penalty</Label>
              <Input type="number" value={allocation.penalty}
                onChange={(e) => setAllocation((a) => ({ ...a, penalty: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <Label className="text-xs">Interest</Label>
              <Input type="number" value={allocation.interest}
                onChange={(e) => setAllocation((a) => ({ ...a, interest: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <Label className="text-xs">Principal</Label>
              <Input type="number" value={allocation.principal}
                onChange={(e) => setAllocation((a) => ({ ...a, principal: Number(e.target.value) || 0 }))} />
            </div>
          </div>

          <div className="text-xs text-muted-foreground flex justify-between">
            <span>Allocated: KES {totalAlloc.toLocaleString()}</span>
            <span className={unallocated > 0.01 ? "text-warning" : ""}>
              Unallocated: KES {unallocated.toLocaleString()}
            </span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handlePost} disabled={submitting || !loanId}>
            {submitting && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            Post
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
