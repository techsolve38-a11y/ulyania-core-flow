import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Search, Smartphone, CheckCircle2 } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface ClientOpt {
  id: string;
  name: string;
  client_code: string;
  phone: string | null;
  mpesa_phone: string | null;
}

interface LoanOpt {
  id: string;
  status: string;
  due_date: string | null;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
}

interface Receipt {
  amount: number;
  phone: string;
  clientName: string;
  reference: string | null;
  transactionId: string | null;
  sentAt: string;
}

const kes = (n: number) =>
  `KES ${Number(n || 0).toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

const statusLabel = (s: string) =>
  s === "pending_approval" ? "Pending approval" :
  s === "posted" ? "Approved & posted" :
  s === "rejected" ? "Rejected" : s.replace("_", " ");

const statusVariant = (s: string): "default" | "secondary" | "destructive" | "outline" =>
  s === "posted" ? "default" : s === "rejected" ? "destructive" : "secondary";

export default function RequestPayment() {
  const { user, loading: userLoading } = useCurrentUser();

  const [search, setSearch] = useState("");
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [clientId, setClientId] = useState<string | null>(null);
  const [loans, setLoans] = useState<LoanOpt[]>([]);
  const [loanId, setLoanId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const selectedClient = useMemo(() => clients.find((c) => c.id === clientId) ?? null, [clients, clientId]);
  const selectedLoan = useMemo(() => loans.find((l) => l.id === loanId) ?? null, [loans, loanId]);

  useEffect(() => {
    let cancelled = false;
    const term = search.trim();
    const run = async () => {
      let query = supabase
        .from("clients")
        .select("id, name, client_code, phone, mpesa_phone")
        .order("name")
        .limit(25);
      if (term) {
        query = query.or(
          `name.ilike.%${term}%,client_code.ilike.%${term}%,phone.ilike.%${term}%,mpesa_phone.ilike.%${term}%`
        );
      }
      const { data, error } = await query;
      if (error) { toast.error("Could not load clients"); return; }
      if (!cancelled) setClients((data || []) as ClientOpt[]);
    };
    const t = setTimeout(run, 200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [search]);

  useEffect(() => {
    if (!clientId) { setLoans([]); setLoanId(null); return; }
    supabase
      .from("loans")
      .select("id, status, due_date, outstanding_principal, outstanding_interest, outstanding_penalty")
      .eq("client_id", clientId)
      .in("status", ["active", "overdue"])
      .order("due_date", { ascending: true })
      .then(({ data, error }) => {
        if (error) { toast.error("Could not load this client's loans"); setLoans([]); return; }
        const list = (data || []) as LoanOpt[];
        setLoans(list);
        setLoanId(list.length === 1 ? list[0].id : null);
      });
    setPhone(selectedClient?.mpesa_phone || selectedClient?.phone || "");
  }, [clientId, selectedClient]);

  useEffect(() => {
    if (!selectedLoan) return;
    const total =
      Number(selectedLoan.outstanding_penalty || 0) +
      Number(selectedLoan.outstanding_interest || 0) +
      Number(selectedLoan.outstanding_principal || 0);
    setAmount(total > 0 ? String(Math.round(total)) : "");
  }, [selectedLoan]);

  const { data: recent, isError: recentError, refetch } = useQuery({
    queryKey: ["my-payment-requests", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transactions")
        .select("id, transaction_date, credit, match_status, payment_phone, provider_reference, provider_status, rejection_reason, client_id")
        .eq("created_by", user!.id)
        .eq("payment_provider", "tuma")
        .order("transaction_date", { ascending: false })
        .limit(20);
      if (error) throw error;
      const rows = (data || []) as any[];
      const ids = [...new Set(rows.map((row) => row.client_id).filter(Boolean))] as string[];
      if (!ids.length) return rows;
      const { data: clients, error: clientsError } = await supabase
        .from("clients").select("id, name, client_code").in("id", ids);
      if (clientsError) throw clientsError;
      const byId = new Map((clients || []).map((client) => [client.id, client]));
      return rows.map((row) => ({ ...row, clients: row.client_id ? byId.get(row.client_id) || null : null }));
    },
  });

  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel("payment-requests-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => refetch())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user?.id, refetch]);

  const send = async () => {
    const amt = Number(amount);
    if (!loanId) { toast.error("Select the loan being repaid"); return; }
    if (!amt || amt <= 0) { toast.error("Enter a valid amount"); return; }
    if (!phone.trim()) { toast.error("Enter the phone number to prompt"); return; }

    setSending(true);
    const { data, error } = await supabase.functions.invoke("tuma-initiate-payment", {
      body: { loan_id: loanId, amount: amt, phone: phone.trim() },
    });
    setSending(false);

    if (error || (data as any)?.error) {
      toast.error((data as any)?.error || "Could not send the payment request");
      return;
    }

    setReceipt({
      amount: amt,
      phone: phone.trim(),
      clientName: selectedClient?.name || "",
      reference: (data as any)?.checkout_request_id ?? null,
      transactionId: (data as any)?.transaction_id ?? null,
      sentAt: new Date().toISOString(),
    });
    toast.success("Payment request sent to the client's phone");
    refetch();
  };

  if (userLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }

  const outstanding = selectedLoan
    ? Number(selectedLoan.outstanding_penalty || 0) +
      Number(selectedLoan.outstanding_interest || 0) +
      Number(selectedLoan.outstanding_principal || 0)
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Request Payment</h1>
        <p className="text-sm text-muted-foreground">
          Send an M-Pesa prompt to a client. The loan balance changes only after back office approves it.
        </p>
      </div>

      <Card className="p-4 space-y-4 max-w-2xl">
        <div className="space-y-2">
          <Label>Client</Label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search by name, phone or client code"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select value={clientId ?? undefined} onValueChange={setClientId}>
            <SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger>
            <SelectContent>
              {clients.map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.name} · {c.client_code}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>Loan</Label>
          <Select value={loanId ?? undefined} onValueChange={setLoanId} disabled={!clientId || loans.length === 0}>
            <SelectTrigger>
              <SelectValue placeholder={clientId && loans.length === 0 ? "No active loans" : "Select loan"} />
            </SelectTrigger>
            <SelectContent>
              {loans.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.status} · due {l.due_date ? format(new Date(l.due_date), "dd MMM yyyy") : "—"} ·{" "}
                  {kes(Number(l.outstanding_penalty) + Number(l.outstanding_interest) + Number(l.outstanding_principal))} outstanding
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {selectedLoan && (
          <div className="rounded-lg border p-3 space-y-1 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Penalty</span><span>{kes(selectedLoan.outstanding_penalty)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Interest</span><span>{kes(selectedLoan.outstanding_interest)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Principal</span><span>{kes(selectedLoan.outstanding_principal)}</span></div>
            <div className="flex justify-between border-t pt-1 font-medium"><span>Total outstanding</span><span>{kes(outstanding)}</span></div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="amount">Amount (KES)</Label>
            <Input id="amount" type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="phone">Phone to prompt</Label>
            <Input id="phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07XX XXX XXX" />
          </div>
        </div>

        <Button onClick={send} disabled={sending || !loanId} className="w-full sm:w-auto">
          {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Smartphone className="w-4 h-4 mr-2" />}
          Send payment request
        </Button>
      </Card>

      {receipt && (
        <Card className="p-4 max-w-2xl border-primary/40">
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle2 className="w-5 h-5 text-primary" />
            <h2 className="font-semibold">Request sent</h2>
            <Badge variant="secondary">Pending approval</Badge>
          </div>
          <dl className="text-sm space-y-1">
            <div className="flex justify-between"><dt className="text-muted-foreground">Client</dt><dd>{receipt.clientName}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Amount</dt><dd className="font-medium">{kes(receipt.amount)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Phone</dt><dd>{receipt.phone}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Reference</dt><dd className="font-mono text-xs truncate">{receipt.reference || "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Sent</dt><dd>{format(new Date(receipt.sentAt), "dd MMM yyyy, HH:mm")}</dd></div>
          </dl>
          <p className="text-xs text-muted-foreground mt-3">
            This does not change the loan balance yet. Back office must approve it once the client pays.
          </p>
        </Card>
      )}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">My recent requests</h2>
        {recentError ? (
          <Card className="p-8 text-center text-sm text-destructive">Could not load recent requests.</Card>
        ) : !recent || recent.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">No payment requests yet.</Card>
        ) : (
          recent.map((tx) => (
            <Card key={tx.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-lg font-semibold">{kes(Number(tx.credit || 0))}</span>
                <Badge variant={statusVariant(tx.match_status)}>{statusLabel(tx.match_status)}</Badge>
                {tx.provider_status && <span className="text-xs text-muted-foreground">· {tx.provider_status}</span>}
              </div>
              <p className="text-sm">
                {tx.clients?.name ? `${tx.clients.name} (${tx.clients.client_code})` : "Unknown client"}
                {tx.payment_phone && <span className="text-muted-foreground"> · {tx.payment_phone}</span>}
              </p>
              <p className="text-xs text-muted-foreground">
                {format(new Date(tx.transaction_date), "dd MMM yyyy, HH:mm")}
                {tx.provider_reference ? ` · ${tx.provider_reference}` : ""}
              </p>
              {tx.match_status === "rejected" && tx.rejection_reason && (
                <p className="text-xs text-destructive mt-1">Reason: {tx.rejection_reason}</p>
              )}
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
