import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, HandCoins } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface ClientOpt { id: string; name: string; client_code: string; phone: string | null; }
interface LoanOpt {
  id: string;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
  status: string;
}

interface Props {
  /** Pre-select a client (e.g. opened from ClientDetail) */
  clientId?: string;
  /** Render a custom trigger; otherwise a default button is used */
  trigger?: React.ReactNode;
  onSubmitted?: () => void;
}

export function RecordCashCollectionDialog({ clientId: presetClient, trigger, onSubmitted }: Props) {
  const [open, setOpen] = useState(false);
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [clientId, setClientId] = useState<string | null>(presetClient ?? null);
  const [loans, setLoans] = useState<LoanOpt[]>([]);
  const [loanId, setLoanId] = useState<string | null>(null);
  const [amount, setAmount] = useState<string>("");
  const [collectionDate, setCollectionDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    supabase.from("clients").select("id, name, client_code, phone").order("name").then(({ data, error }) => {
      if (error) { toast.error("Could not load clients"); return; }
      setClients((data || []) as ClientOpt[]);
    });
  }, [open]);

  useEffect(() => {
    if (!clientId) { setLoans([]); setLoanId(null); return; }
    supabase.from("loans")
      .select("id, outstanding_principal, outstanding_interest, outstanding_penalty, status")
      .eq("client_id", clientId)
      .in("status", ["active", "overdue"])
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) { toast.error("Could not load this client's loans"); setLoans([]); return; }
        const list = (data || []) as LoanOpt[];
        setLoans(list);
        if (list.length === 1) setLoanId(list[0].id);
      });
  }, [clientId]);

  const reset = () => {
    setClientId(presetClient ?? null);
    setLoanId(null);
    setAmount("");
    setNote("");
    setCollectionDate(new Date().toISOString().slice(0, 16));
  };

  const handleSubmit = async () => {
    const amt = Number(amount);
    if (!clientId) { toast.error("Select a client"); return; }
    if (!amt || amt <= 0) { toast.error("Enter a valid amount"); return; }

    setSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const client = clients.find((c) => c.id === clientId);

      const { error } = await supabase.from("transactions").insert({
        transaction_date: new Date(collectionDate).toISOString(),
        credit: amt,
        debit: 0,
        running_balance: 0,
        description: `Field collection from ${client?.name ?? ""}${note ? ` — ${note}` : ""}`,
        match_status: "pending_approval",
        match_reason: "Field officer cash collection",
        match_confidence: 1,
        client_id: clientId,
        loan_id: loanId,
        created_by: user?.id ?? null,
      });
      if (error) throw error;

      toast.success("Submitted for back-office approval");
      reset();
      setOpen(false);
      onSubmitted?.();
    } catch (e: any) {
      toast.error(e.message || "Failed to submit");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <HandCoins className="w-4 h-4 mr-2" />
            Record Cash Collection
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record Cash Collection</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-xs text-muted-foreground">
            Submission is queued for back-office approval. Loan balances update only after they post it.
          </p>

          <div>
            <Label className="text-xs">Client *</Label>
            <Select value={clientId || ""} onValueChange={(v) => { setClientId(v); setLoanId(null); }}>
              <SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger>
              <SelectContent>
                {clients.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} • {c.client_code}{c.phone ? ` • ${c.phone}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-xs">Loan (optional)</Label>
            <Select value={loanId || ""} onValueChange={setLoanId} disabled={!clientId || loans.length === 0}>
              <SelectTrigger>
                <SelectValue placeholder={
                  !clientId ? "Pick client first" :
                  loans.length === 0 ? "No active loans — back-office will assign" :
                  "Select loan"
                } />
              </SelectTrigger>
              <SelectContent>
                {loans.map((l) => {
                  const outstanding = Number(l.outstanding_penalty) + Number(l.outstanding_interest) + Number(l.outstanding_principal);
                  return (
                    <SelectItem key={l.id} value={l.id}>
                      {l.status} • outstanding KES {outstanding.toLocaleString()}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="text-xs">Amount (KES) *</Label>
              <Input type="number" inputMode="decimal" value={amount}
                onChange={(e) => setAmount(e.target.value)} placeholder="0" />
            </div>
            <div>
              <Label className="text-xs">Collected at</Label>
              <Input type="datetime-local" value={collectionDate}
                onChange={(e) => setCollectionDate(e.target.value)} />
            </div>
          </div>

          <div>
            <Label className="text-xs">Note</Label>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. paid at shop, no receipt" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            Submit for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
