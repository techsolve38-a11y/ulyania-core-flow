import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Inbox, Search, CheckCircle2, XCircle } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";

interface ReconTx {
  id: string;
  transaction_date: string;
  description: string | null;
  credit: number | null;
  match_status: string;
  match_confidence: number | null;
  match_reason: string | null;
  client_id: string | null;
  loan_id: string | null;
  payment_phone: string | null;
  payment_provider: string | null;
  provider_transaction_id: string | null;
  provider_status: string | null;
  provider_payload: Record<string, unknown> | null;
  created_by: string | null;
  clients?: { name: string; client_code: string } | null;
}

interface ClientOpt { id: string; name: string; client_code: string; phone: string | null; mpesa_phone: string | null }
interface LoanOpt {
  id: string;
  status: string;
  due_date: string | null;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
}

const STATUS_TABS = [
  { key: "pending_approval", label: "Field collections" },
  { key: "all", label: "All pending" },
  { key: "matched", label: "Suggested match" },
  { key: "unmatched", label: "Unmatched" },
] as const;

const kes = (n: number) =>
  `KES ${Number(n || 0).toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

function payerFromPayload(payload: Record<string, any> | null): { name: string | null; phone: string | null } {
  if (!payload) return { name: null, phone: null };
  const get = (keys: string[]): string | null => {
    const walk = (o: any): any => {
      if (!o || typeof o !== "object") return undefined;
      for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k];
      for (const v of Object.values(o)) {
        if (v && typeof v === "object") { const f = walk(v); if (f !== undefined) return f; }
      }
      return undefined;
    };
    const v = walk(payload);
    return v === undefined ? null : String(v);
  };
  const direct = get(["payer_name", "customer_name", "sender_name", "full_name", "name"]);
  const composed = [get(["first_name"]), get(["last_name"])].filter(Boolean).join(" ").trim();
  return { name: direct || composed || null, phone: get(["phone", "phone_number", "msisdn"]) };
}

function allocate(amount: number, loan: LoanOpt | null) {
  if (!loan) return { penalty: 0, interest: 0, principal: 0, unallocated: amount };
  let remaining = amount;
  const penalty = Math.min(remaining, Number(loan.outstanding_penalty) || 0);
  remaining -= penalty;
  const interest = Math.min(remaining, Number(loan.outstanding_interest) || 0);
  remaining -= interest;
  const principal = Math.min(remaining, Number(loan.outstanding_principal) || 0);
  remaining -= principal;
  return { penalty, interest, principal, unallocated: Math.max(0, remaining) };
}

export default function Reconciliation() {
  const { user, loading: userLoading } = useCurrentUser();
  const navigate = useNavigate();
  const [tab, setTab] = useState<(typeof STATUS_TABS)[number]["key"]>("pending_approval");
  const [active, setActive] = useState<ReconTx | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ReconTx | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isStaff = user?.role === "admin" || user?.role === "back_office";

  useEffect(() => {
    if (!userLoading && user && !isStaff) navigate("/", { replace: true });
  }, [userLoading, user, isStaff, navigate]);

  const { data: rows, isLoading, isError, refetch } = useQuery({
    queryKey: ["reconciliation", tab],
    enabled: !!isStaff,
    queryFn: async () => {
      const statuses = tab === "all" ? ["unmatched", "matched", "pending_approval"] : [tab];
      const { data, error } = await supabase
        .from("transactions")
        .select(
          "id, transaction_date, description, credit, match_status, match_confidence, match_reason, client_id, loan_id, payment_phone, payment_provider, provider_transaction_id, provider_status, provider_payload, created_by"
        )
        .in("match_status", statuses)
        .gt("credit", 0)
        .order("transaction_date", { ascending: false })
        .limit(200);
      if (error) throw error;
      const transactions = (data || []) as unknown as ReconTx[];
      const clientIds = Array.from(new Set(transactions.map((tx) => tx.client_id).filter(Boolean))) as string[];
      if (clientIds.length === 0) return transactions;

      const { data: clients, error: clientsError } = await supabase
        .from("clients")
        .select("id, name, client_code")
        .in("id", clientIds);
      if (clientsError) throw clientsError;

      const clientsById = new Map((clients || []).map((client) => [client.id, client]));
      return transactions.map((tx) => ({
        ...tx,
        clients: tx.client_id ? clientsById.get(tx.client_id) ?? null : null,
      }));
    },
  });

  const { data: counts, refetch: refetchCounts } = useQuery({
    queryKey: ["reconciliation-counts"],
    enabled: !!isStaff,
    queryFn: async () => {
      const statuses = ["pending_approval", "matched", "unmatched"];
      const results = await Promise.all(
        statuses.map((s) =>
          supabase
            .from("transactions")
            .select("id", { count: "exact", head: true })
            .eq("match_status", s)
            .gt("credit", 0)
        )
      );
      const map: Record<string, number> = {};
      statuses.forEach((s, i) => { map[s] = results[i].count ?? 0; });
      map.all = statuses.reduce((sum, s) => sum + (map[s] || 0), 0);
      return map;
    },
  });

  const officerIds = useMemo(
    () => Array.from(new Set((rows || []).map((r) => r.created_by).filter(Boolean))) as string[],
    [rows]
  );

  const { data: officers } = useQuery({
    queryKey: ["reconciliation-officers", officerIds.join(",")],
    enabled: officerIds.length > 0,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("user_id, full_name")
        .in("user_id", officerIds);
      const map: Record<string, string> = {};
      (data || []).forEach((p: any) => { if (p.full_name) map[p.user_id] = p.full_name; });
      return map;
    },
  });

  // Live refresh so a newly submitted collection appears without a manual reload.
  useEffect(() => {
    if (!isStaff) return;
    const channel = supabase
      .channel("reconciliation-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => {
        refetch();
        refetchCounts();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [isStaff, refetch, refetchCounts]);


  const submitReject = async () => {
    if (!rejectTarget || rejectReason.trim().length < 3) return;
    setSubmitting(true);
    const { data, error } = await supabase.functions.invoke("tuma-approve-payment", {
      body: { action: "reject", transaction_id: rejectTarget.id, rejection_reason: rejectReason.trim() },
    });
    setSubmitting(false);
    if (error || (data as any)?.error) {
      toast.error((data as any)?.error || "Could not reject the payment");
      return;
    }
    toast.success("Payment rejected");
    setRejectTarget(null);
    setRejectReason("");
    refetch();
    refetchCounts();
  };

  if (userLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!isStaff) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Payment Reconciliation</h1>
        <p className="text-sm text-muted-foreground">
          Field collections and incoming paybill payments. Nothing affects a loan balance until you approve it here.
        </p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList className="flex-wrap h-auto">
          {STATUS_TABS.map((t) => {
            const count = counts?.[t.key] ?? 0;
            return (
              <TabsTrigger key={t.key} value={t.key} className="gap-1.5">
                {t.label}
                {count > 0 && (
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{count}</Badge>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : isError ? (
        <Card className="p-10 text-center">
          <XCircle className="w-8 h-8 mx-auto mb-3 text-destructive" />
          <p className="text-sm font-medium">Could not load payments.</p>
          <p className="text-sm text-muted-foreground mt-1">Please refresh the page and try again.</p>
        </Card>
      ) : !rows || rows.length === 0 ? (
        <Card className="p-10 text-center">
          <Inbox className="w-8 h-8 mx-auto mb-3 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">No payments awaiting reconciliation.</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map((tx) => {
            const payer = payerFromPayload(tx.provider_payload as Record<string, any> | null);
            return (
              <Card key={tx.id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-semibold">{kes(Number(tx.credit || 0))}</span>
                      <Badge variant={tx.match_status === "matched" ? "default" : "secondary"}>
                        {tx.match_status.replace("_", " ")}
                      </Badge>
                      {tx.provider_transaction_id && (
                        <span className="font-mono text-xs text-muted-foreground">{tx.provider_transaction_id}</span>
                      )}
                      {tx.provider_status && (
                        <span className="text-xs text-muted-foreground">· {tx.provider_status}</span>
                      )}
                    </div>
                    <p className="text-sm">
                      {payer.name || tx.clients?.name || "Unknown payer"}
                      {(payer.phone || tx.payment_phone) && (
                        <span className="text-muted-foreground"> · {payer.phone || tx.payment_phone}</span>
                      )}
                    </p>
                    {tx.match_status === "pending_approval" && (
                      <p className="text-sm text-muted-foreground">
                        {tx.clients ? (
                          <>Client: <span className="font-medium text-foreground">{tx.clients.name}</span> ({tx.clients.client_code}) · </>
                        ) : "No client selected · "}
                        Submitted by{" "}
                        <span className="font-medium text-foreground">
                          {(tx.created_by && officers?.[tx.created_by]) || "staff"}
                        </span>
                        {tx.payment_provider === "tuma" ? " · M-Pesa request" : " · cash collection"}
                      </p>
                    )}
                    {tx.match_status === "matched" && tx.clients && (
                      <p className="text-sm text-muted-foreground">
                        Suggested: <span className="font-medium text-foreground">{tx.clients.name}</span>{" "}
                        ({tx.clients.client_code}) · {Math.round(Number(tx.match_confidence || 0) * 100)}% confidence
                        {tx.loan_id ? "" : " · loan not determined"}
                      </p>
                    )}
                    {tx.match_reason && (
                      <p className="text-xs text-muted-foreground">{tx.match_reason}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(tx.transaction_date), "dd MMM yyyy, HH:mm")}
                    </p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button size="sm" onClick={() => setActive(tx)}>
                      <CheckCircle2 className="w-4 h-4 mr-1.5" /> Review & Post
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => { setRejectTarget(tx); setRejectReason(""); }}>
                      <XCircle className="w-4 h-4 mr-1.5" /> Reject
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {active && (
        <ApprovalDialog
          tx={active}
          onClose={() => setActive(null)}
          onDone={() => { setActive(null); refetch(); refetchCounts(); }}
        />
      )}

      <Dialog open={!!rejectTarget} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject payment</DialogTitle>
            <DialogDescription>
              This payment will be marked rejected and will not affect any loan balance.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reject-reason">Reason (required)</Label>
            <Textarea
              id="reject-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Duplicate entry / not a loan repayment"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={submitting || rejectReason.trim().length < 3}
              onClick={submitReject}
            >
              {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Reject payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ApprovalDialog({ tx, onClose, onDone }: { tx: ReconTx; onClose: () => void; onDone: () => void }) {
  const amount = Number(tx.credit || 0);
  const [search, setSearch] = useState("");
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [clientId, setClientId] = useState<string | null>(tx.client_id);
  const [loans, setLoans] = useState<LoanOpt[]>([]);
  const [loanId, setLoanId] = useState<string | null>(tx.loan_id);
  const [submitting, setSubmitting] = useState(false);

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
      const { data } = await query;
      if (!cancelled) setClients((data || []) as ClientOpt[]);
    };
    const t = setTimeout(run, 200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [search]);

  useEffect(() => {
    if (!clientId) { setLoans([]); return; }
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
        setLoanId((prev) => (prev && list.some((l) => l.id === prev) ? prev : list.length === 1 ? list[0].id : null));
      });
  }, [clientId]);

  const selectedLoan = useMemo(() => loans.find((l) => l.id === loanId) ?? null, [loans, loanId]);
  const alloc = useMemo(() => allocate(amount, selectedLoan), [amount, selectedLoan]);

  const approve = async () => {
    if (!clientId || !loanId) return;
    setSubmitting(true);
    const { data, error } = await supabase.functions.invoke("tuma-approve-payment", {
      body: { action: "approve", transaction_id: tx.id, client_id: clientId, loan_id: loanId },
    });
    setSubmitting(false);
    if (error || (data as any)?.error) {
      toast.error((data as any)?.error || "Could not post the payment");
      return;
    }
    toast.success("Payment posted to the loan");
    onDone();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Review & post {kes(amount)}</DialogTitle>
          <DialogDescription>
            {tx.provider_transaction_id ? `Receipt ${tx.provider_transaction_id} · ` : ""}
            {format(new Date(tx.transaction_date), "dd MMM yyyy, HH:mm")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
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
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} · {c.client_code}
                  </SelectItem>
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
            <div className="rounded-lg border p-3 space-y-2 text-sm">
              <p className="font-medium">Allocation preview (penalty → interest → principal)</p>
              {[
                ["Penalty", alloc.penalty, selectedLoan.outstanding_penalty],
                ["Interest", alloc.interest, selectedLoan.outstanding_interest],
                ["Principal", alloc.principal, selectedLoan.outstanding_principal],
              ].map(([label, applied, before]) => (
                <div key={label as string} className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{label as string}</span>
                  <span>
                    {kes(Number(before))} − {kes(Number(applied))} ={" "}
                    <span className="font-medium">{kes(Number(before) - Number(applied))}</span>
                  </span>
                </div>
              ))}
              {alloc.unallocated > 0 && (
                <p className="text-muted-foreground">
                  Overpayment of {kes(alloc.unallocated)}: the loan closes, the next loan's processing fee is taken first,
                  and any balance is held as credit for the client's next loan.
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!clientId || !loanId || submitting} onClick={approve}>
            {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Approve &amp; Post
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
