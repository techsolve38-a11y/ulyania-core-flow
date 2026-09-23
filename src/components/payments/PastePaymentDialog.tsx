import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, Sparkles, MessageSquareText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Parsed {
  amount: number | null;
  phone: string | null;
  sender_name: string | null;
  mpesa_code: string | null;
  transaction_date: string | null;
  raw_summary: string;
}

interface Candidate {
  client_id: string;
  client_name: string;
  client_code: string;
  loan_id: string | null;
  outstanding: number;
  allocation: { penalty: number; interest: number; principal: number; unallocated: number } | null;
  reason: string;
}

interface ClientOpt { id: string; name: string; client_code: string; }
interface LoanOpt {
  id: string;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
  status: string;
}

interface Props {
  trigger?: React.ReactNode;
  onPosted?: () => void;
}

function getFunctionErrorMessage(status: number, body: unknown) {
  const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
    ? body.error
    : null;

  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "Only administrators and back-office users can parse payments.";
  if (status === 402) return message || "AI credits are exhausted. Add credits and try again.";
  if (status === 429) return message || "Too many requests. Please wait briefly and try again.";
  return message || `Payment parsing failed (${status}). Please try again.`;
}

export function PastePaymentDialog({ trigger, onPosted }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);

  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [clientId, setClientId] = useState<string | null>(null);
  const [loans, setLoans] = useState<LoanOpt[]>([]);
  const [loanId, setLoanId] = useState<string | null>(null);
  const [amount, setAmount] = useState<number>(0);
  const [allocation, setAllocation] = useState({ penalty: 0, interest: 0, principal: 0 });
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setText(""); setParsed(null); setCandidates([]);
    setClientId(null); setLoanId(null); setLoans([]);
    setAmount(0); setAllocation({ penalty: 0, interest: 0, principal: 0 });
  };

  useEffect(() => { if (!open) reset(); }, [open]);

  // Lazy-load client list once parsed (so manual pick works)
  useEffect(() => {
    if (!parsed) return;
    supabase.from("clients").select("id, name, client_code").order("name").then(({ data, error }) => {
      if (error) { toast.error("Could not load clients"); return; }
      setClients((data || []) as ClientOpt[]);
    });
  }, [parsed]);

  // Load loans whenever client changes
  useEffect(() => {
    if (!clientId) { setLoans([]); return; }
    supabase.from("loans")
      .select("id, outstanding_principal, outstanding_interest, outstanding_penalty, status")
      .eq("client_id", clientId)
      .in("status", ["active", "overdue"])
      .order("due_date", { ascending: true })
      .then(({ data, error }) => {
        if (error) { toast.error("Could not load this client's loans"); setLoans([]); return; }
        const list = (data || []) as LoanOpt[];
        setLoans(list);
        if (list.length === 1 && !loanId) setLoanId(list[0].id);
      });
  }, [clientId]);

  // Recompute strict P/I/P allocation when loan or amount changes
  useEffect(() => {
    const loan = loans.find((l) => l.id === loanId);
    if (!loan) return;
    let remaining = amount;
    const penalty = Math.min(remaining, Number(loan.outstanding_penalty)); remaining -= penalty;
    const interest = Math.min(remaining, Number(loan.outstanding_interest)); remaining -= interest;
    const principal = Math.min(remaining, Number(loan.outstanding_principal));
    setAllocation({ penalty, interest, principal });
  }, [loanId, amount, loans]);

  const handleParse = async () => {
    if (text.trim().length < 10) { toast.error("Paste a longer message"); return; }
    setParsing(true);
    try {
      // Validate the saved session before invoking the protected function. A stale
      // refresh token otherwise surfaces as the misleading "Failed to send" error.
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        await supabase.auth.signOut({ scope: "local" });
        toast.error("Your session has expired. Please sign in again.");
        window.location.assign("/auth");
        return;
      }

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) {
        await supabase.auth.signOut({ scope: "local" });
        toast.error("Your session has expired. Please sign in again.");
        window.location.assign("/auth");
        return;
      }

      const functionUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/parse-payment-sms`;
      let response: Response;
      try {
        response = await fetch(functionUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: text.trim() }),
        });
      } catch {
        throw new Error("The payment parser could not be reached. Check your connection and try again.");
      }

      let responseBody: unknown = null;
      try {
        responseBody = await response.json();
      } catch {
        responseBody = null;
      }

      if (!response.ok) {
        if (response.status === 401) {
          await supabase.auth.signOut({ scope: "local" });
          toast.error("Your session has expired. Please sign in again.");
          window.location.assign("/auth");
          return;
        }
        throw new Error(getFunctionErrorMessage(response.status, responseBody));
      }

      if (!responseBody || typeof responseBody !== "object" || !("parsed" in responseBody)) {
        throw new Error("The payment parser returned an invalid response. Please try again.");
      }

      const res = responseBody as { parsed: Parsed; candidates?: Candidate[] };
      setParsed(res.parsed);
      setCandidates(res.candidates || []);
      setAmount(Number(res.parsed.amount || 0));

      // Auto-pick if exactly one candidate with a loan
      const usable = (res.candidates || []).filter((c) => c.loan_id);
      if (usable.length === 1) {
        setClientId(usable[0].client_id);
        setLoanId(usable[0].loan_id);
        if (usable[0].allocation) {
          setAllocation({
            penalty: usable[0].allocation.penalty,
            interest: usable[0].allocation.interest,
            principal: usable[0].allocation.principal,
          });
        }
      } else if (res.candidates?.length === 1) {
        setClientId(res.candidates[0].client_id);
      }

      if (!res.parsed.amount) {
        toast.warning("Couldn't read an amount — please enter it manually");
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to parse message");
    } finally {
      setParsing(false);
    }
  };

  const totalAlloc = allocation.penalty + allocation.interest + allocation.principal;
  const unallocated = Math.max(0, amount - totalAlloc);

  // AI returns transaction_date as a naive Nairobi clock time (no timezone).
  // Without an offset the DB treats it as UTC, making today's payments look "future".
  // Normalize to a true instant (assume Africa/Nairobi, UTC+3) and clamp small skews.
  const normalizeTransactionDate = (raw: string | null | undefined): string => {
    if (!raw) return new Date().toISOString();
    let s = raw.trim();
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) s = `${s}+03:00`;
    let d = new Date(s);
    if (isNaN(d.getTime())) return new Date().toISOString();
    const now = new Date();
    if (d.getTime() > now.getTime()) d = now;
    return d.toISOString();
  };

  const handlePost = async () => {
    if (!clientId || !loanId) { toast.error("Select a client and loan"); return; }
    if (!amount || amount <= 0) { toast.error("Enter a payment amount"); return; }
    if (totalAlloc > amount + 0.01) { toast.error("Allocation exceeds amount"); return; }
    const loan = loans.find((l) => l.id === loanId);
    if (!loan) return;

    setSubmitting(true);
    try {
      // Build description that surfaces ref + date in the repayment history
      const parts: string[] = [];
      if (parsed?.mpesa_code) parts.push(`Ref ${parsed.mpesa_code}`);
      if (parsed?.transaction_date) {
        const d = new Date(parsed.transaction_date);
        if (!isNaN(d.getTime())) parts.push(d.toLocaleString("en-KE", { dateStyle: "short", timeStyle: "short" }));
      }
      const summary = parsed?.raw_summary || text.trim().slice(0, 200);
      const description = parts.length ? `${parts.join(" • ")} — ${summary}` : summary;

      const { error } = await supabase.rpc("record_manual_payment", {
        _loan_id: loanId,
        _amount: amount,
        _transaction_date: normalizeTransactionDate(parsed?.transaction_date),
        _description: description,
        _provider_transaction_id: parsed?.mpesa_code || null,
        _provider_payload: JSON.parse(JSON.stringify({ parsed, original_message: text.trim() })),
      });
      if (error) throw error;

      toast.success(amount >= Number(loan.outstanding_penalty) + Number(loan.outstanding_interest) + Number(loan.outstanding_principal) - 0.01 ? "Posted — loan fully repaid" : "Payment posted");
      setOpen(false);
      onPosted?.();
    } catch (e: any) {
      toast.error(e?.message || "Failed to post");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <MessageSquareText className="w-4 h-4 mr-2" />
            Paste Payment SMS
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            AI Paste Payment
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label className="text-xs">Paste M-Pesa / bank notification</Label>
            <Textarea
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. SGH7K8L9MN Confirmed. KSh 5,000 received from JOHN DOE 0712345678 on 19/6/26 at 10:32 AM. New balance is..."
              disabled={parsing || submitting}
            />
            <div className="flex justify-end mt-2">
              <Button onClick={handleParse} disabled={parsing || !text.trim()} size="sm">
                {parsing && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                {parsed ? "Re-parse" : "Parse with AI"}
              </Button>
            </div>
          </div>

          {parsed && (
            <>
              <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1 text-xs">
                <div className="flex flex-wrap gap-2">
                  {parsed.amount != null && <Badge variant="default">KES {Number(parsed.amount).toLocaleString()}</Badge>}
                  {parsed.phone && <Badge variant="secondary">{parsed.phone}</Badge>}
                  {parsed.sender_name && <Badge variant="secondary">{parsed.sender_name}</Badge>}
                  {parsed.mpesa_code && <Badge variant="outline">{parsed.mpesa_code}</Badge>}
                </div>
                <p className="text-muted-foreground pt-1">{parsed.raw_summary}</p>
                {candidates.length === 0 && (
                  <p className="text-warning">No matching client found — pick one manually.</p>
                )}
                {candidates.length > 1 && (
                  <p className="text-warning">{candidates.length} possible clients — confirm the right one.</p>
                )}
              </div>

              <div>
                <Label className="text-xs">Client</Label>
                <Select value={clientId || ""} onValueChange={(v) => { setClientId(v); setLoanId(null); }}>
                  <SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger>
                  <SelectContent>
                    {candidates.map((c) => (
                      <SelectItem key={c.client_id} value={c.client_id}>
                        ⭐ {c.client_name} ({c.client_code}) — {c.reason}
                      </SelectItem>
                    ))}
                    {clients
                      .filter((c) => !candidates.find((cd) => cd.client_id === c.id))
                      .map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name} ({c.client_code})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs">Loan</Label>
                <Select value={loanId || ""} onValueChange={setLoanId} disabled={!clientId}>
                  <SelectTrigger>
                    <SelectValue placeholder={loans.length ? "Select loan" : "No active loans"} />
                  </SelectTrigger>
                  <SelectContent>
                    {loans.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.status} • outstanding KES{" "}
                        {(Number(l.outstanding_penalty) + Number(l.outstanding_interest) + Number(l.outstanding_principal)).toLocaleString()}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs">Amount (KES)</Label>
                <Input
                  type="number"
                  value={amount || ""}
                  onChange={(e) => setAmount(Number(e.target.value) || 0)}
                />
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
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={handlePost} disabled={submitting || !parsed || !loanId}>
            {submitting && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            Post Payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
