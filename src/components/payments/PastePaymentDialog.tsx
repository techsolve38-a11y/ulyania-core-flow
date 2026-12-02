import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, Sparkles, MessageSquareText, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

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
  reason: string;
}

interface ServerItem {
  index: number;
  text: string;
  parsed: Parsed | null;
  source: "rules" | "ai" | null;
  error: string | null;
  duplicate: "already_recorded" | "repeated_in_paste" | null;
  candidates: Candidate[];
}

interface LoanOpt {
  id: string;
  outstanding: number;
  status: string;
}

type RowStatus = "ready" | "posting" | "posted" | "failed";

interface Row extends ServerItem {
  clientId: string | null;
  loanId: string | null;
  amount: number;
  selected: boolean;
  status: RowStatus;
  message: string | null;
}

interface Props {
  trigger?: React.ReactNode;
  onPosted?: () => void;
}

const kes = (n: number) => `KES ${Number(n || 0).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;

// Parsed dates are Kenyan clock time without a zone: store the true instant (UTC+3),
// and never in the future (small clock differences).
function toInstant(raw: string | null | undefined): string {
  if (!raw) return new Date().toISOString();
  let s = raw.trim();
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) s = `${s}+03:00`;
  const d = new Date(s);
  if (isNaN(d.getTime())) return new Date().toISOString();
  return (d.getTime() > Date.now() ? new Date() : d).toISOString();
}

function fmtWhen(raw: string | null) {
  if (!raw) return "No date";
  const d = new Date(toInstant(raw));
  return d.toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" });
}

// ai=false: fast pass, known formats only; other messages come back with error "needs_ai".
async function callParser(text: string, ai: boolean): Promise<ServerItem[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    window.location.assign("/auth");
    throw new Error("Your session has expired. Please sign in again.");
  }
  let res: Response;
  try {
    res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/parse-payment-sms`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text, ai }),
    });
  } catch {
    throw new Error("The payment reader could not be reached. Check your connection and try again.");
  }
  const body = await res.json().catch(() => null);
  if (res.status === 401) {
    await supabase.auth.signOut({ scope: "local" });
    window.location.assign("/auth");
    throw new Error("Your session has expired. Please sign in again.");
  }
  if (res.status === 403) throw new Error("Only admin and back-office users can post payments.");
  if (!res.ok) throw new Error(body?.error || `Reading payments failed (${res.status}). Please try again.`);
  return (body?.items ?? []) as ServerItem[];
}

export function PastePaymentDialog({ trigger, onPosted }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [posting, setPosting] = useState(false);
  const [loansByClient, setLoansByClient] = useState<Record<string, LoanOpt[]>>({});

  // All clients, for picking one by hand (cached across opens).
  const { data: clients = [] } = useQuery({
    queryKey: ["clients-basic"],
    enabled: open,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("clients").select("id, name, client_code").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (!open) { setText(""); setRows(null); setLoansByClient({}); }
  }, [open]);

  const loadLoans = async (clientId: string): Promise<LoanOpt[]> => {
    if (loansByClient[clientId]) return loansByClient[clientId];
    const { data, error } = await supabase.from("loans")
      .select("id, outstanding_principal, outstanding_interest, outstanding_penalty, status, due_date")
      .eq("client_id", clientId)
      .in("status", ["active", "overdue"])
      .order("due_date", { ascending: true });
    if (error) { toast.error("Could not load this client's loans"); return []; }
    const list = (data ?? []).map((l) => ({
      id: l.id,
      status: l.status,
      outstanding: Number(l.outstanding_principal || 0) + Number(l.outstanding_interest || 0) + Number(l.outstanding_penalty || 0),
    })).sort((a, b) => (a.status === "overdue" ? -1 : 0) - (b.status === "overdue" ? -1 : 0));
    setLoansByClient((m) => ({ ...m, [clientId]: list }));
    return list;
  };

  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs && rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const toRow = (it: ServerItem): Row => {
    const usable = it.candidates.filter((c) => c.loan_id);
    const pick = usable.length === 1 ? usable[0] : it.candidates.length === 1 ? it.candidates[0] : null;
    if (pick?.client_id) loadLoans(pick.client_id);
    return {
      ...it,
      clientId: pick?.client_id ?? null,
      loanId: pick?.loan_id ?? null,
      amount: Number(it.parsed?.amount || 0),
      selected: !it.duplicate && !!pick?.loan_id && !!it.parsed?.amount,
      status: "ready",
      message: null,
    };
  };

  const handleRead = async () => {
    if (text.trim().length < 10) { toast.error("Paste at least one payment message"); return; }
    setReading(true);
    let first: Row[];
    try {
      const items = await callParser(text.trim(), false);
      if (items.length === 0) { toast.error("No payment messages found"); return; }
      first = items.map(toRow);
      setRows(first);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to read payments");
      return;
    } finally {
      setReading(false);
    }

    // Unusual messages: read them with AI in the background; the rest can be posted meanwhile.
    const pending = first.map((r, i) => ({ r, i })).filter(({ r }) => r.error === "needs_ai");
    if (pending.length === 0) return;
    try {
      const aiItems = await callParser(pending.map(({ r }) => r.text).join("\n\n"), true);
      const filled = pending.map(({ r }, k) => {
        const it = aiItems[k];
        return it
          ? toRow({ ...it, index: r.index, text: r.text })
          : { ...r, error: "Couldn't read this message — enter it by hand", parsed: null };
      });
      setRows((rs) => {
        if (!rs) return rs;
        const next = [...rs];
        pending.forEach(({ i }, k) => { if (next[i]?.error === "needs_ai") next[i] = filled[k]; });
        return next;
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "AI reading failed";
      setRows((rs) => rs && rs.map((r) => (r.error === "needs_ai" ? { ...r, error: msg } : r)));
    }
  };

  const chooseClient = async (i: number, clientId: string) => {
    update(i, { clientId, loanId: null });
    const list = await loadLoans(clientId);
    update(i, { clientId, loanId: list[0]?.id ?? null, selected: !!list[0] && !!rows?.[i]?.amount && !rows?.[i]?.duplicate });
  };

  const toPost = useMemo(() => (rows ?? []).filter((r) => r.selected && r.status !== "posted"), [rows]);
  const totalToPost = toPost.reduce((s, r) => s + r.amount, 0);
  const allDone = !!rows && rows.length > 0 && rows.every((r) => r.status === "posted" || !r.selected);

  const handlePostAll = async () => {
    if (!rows) return;
    const invalid = toPost.find((r) => !r.loanId || !(r.amount > 0));
    if (invalid) { toast.error("Each ticked payment needs a client, a loan and an amount"); return; }
    setPosting(true);
    let ok = 0, failed = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.selected || r.status === "posted") continue;
      update(i, { status: "posting", message: null });
      const p = r.parsed;
      const parts: string[] = [];
      if (p?.mpesa_code) parts.push(`Ref ${p.mpesa_code}`);
      if (p?.transaction_date) parts.push(fmtWhen(p.transaction_date));
      const summary = p?.raw_summary || r.text.slice(0, 200);
      const { error } = await supabase.rpc("record_manual_payment", {
        _loan_id: r.loanId!,
        _amount: r.amount,
        _transaction_date: toInstant(p?.transaction_date),
        _description: parts.length ? `${parts.join(" • ")} — ${summary}` : summary,
        _provider_transaction_id: p?.mpesa_code || null,
        _provider_payload: JSON.parse(JSON.stringify({ parsed: p, original_message: r.text, source: r.source, tz: "eat" })),
      });
      if (error) {
        failed++;
        const dup = /duplicate|unique/i.test(error.message);
        update(i, { status: "failed", message: dup ? "Already recorded" : error.message });
      } else {
        ok++;
        update(i, { status: "posted", selected: false, message: null });
      }
    }
    setPosting(false);
    setLoansByClient({}); // balances changed
    if (ok) onPosted?.();
    if (failed) toast.error(`${ok} posted, ${failed} failed — see the list`);
    else toast.success(`${ok} payment${ok === 1 ? "" : "s"} posted`);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !posting && setOpen(o)}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <MessageSquareText className="w-4 h-4 mr-2" />
            Paste Payment SMS
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            Paste Payments
          </DialogTitle>
          <DialogDescription>
            Paste one or many payment messages at once. Each one is matched to a client's loan for you to check, then
            post them all together.
          </DialogDescription>
        </DialogHeader>

        {!rows ? (
          <div className="space-y-3">
            <Textarea
              rows={8}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"Paste messages here, e.g.\nConfirmed. KES. 2,000.00 to ULYANIA INVESTMENTS LTD A/C Ref. No. 885713 Via MPESA Ref UIU4L8FYFN by JANE DOE on 04-11-2026 at 19:28.Thank you.\nConfirmed. KES. 500.00 from JOHN DOE. 254712345678 received Ref. UIU5Q96VCQ on 04-11-2026 at 20:10. Thank you"}
              disabled={reading}
              autoFocus
            />
            <div className="flex justify-end">
              <Button onClick={handleRead} disabled={reading || !text.trim()}>
                {reading && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                Read payments
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {rows.map((r, i) => {
              const loans = r.clientId ? loansByClient[r.clientId] : undefined;
              const locked = r.status === "posted" || r.status === "posting" || posting;
              return (
                <div
                  key={i}
                  className={cn(
                    "rounded-lg border p-3 space-y-2",
                    r.status === "posted" && "bg-success/5 border-success/30",
                    r.status === "failed" && "border-destructive/40",
                    r.duplicate && r.status !== "posted" && "opacity-70",
                  )}
                >
                  <div className="flex items-start gap-3">
                    <Checkbox
                      className="mt-1"
                      checked={r.selected}
                      disabled={locked || !r.parsed}
                      onCheckedChange={(v) => update(i, { selected: !!v })}
                      aria-label="Post this payment"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold">{r.parsed?.amount ? kes(r.parsed.amount) : "Amount?"}</span>
                        <span className="text-muted-foreground">{fmtWhen(r.parsed?.transaction_date ?? null)}</span>
                        {r.parsed?.mpesa_code && <span className="font-mono text-xs text-muted-foreground">{r.parsed.mpesa_code}</span>}
                        <span className="truncate">{r.parsed?.sender_name ?? r.parsed?.phone ?? ""}</span>
                        {r.source === "ai" && <Badge variant="outline" className="text-[10px]">read by AI — check</Badge>}
                      </div>

                      {r.status === "posted" ? (
                        <p className="text-xs text-success flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Posted</p>
                      ) : r.duplicate ? (
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {r.duplicate === "already_recorded" ? "Already recorded — skipped" : "Same code appears twice in this paste — skipped"}
                        </p>
                      ) : r.error === "needs_ai" ? (
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Unusual message — reading with AI… You can post the others meanwhile.
                        </p>
                      ) : !r.parsed ? (
                        <div className="space-y-1">
                          <p className="text-xs text-destructive flex items-center gap-1"><XCircle className="w-3.5 h-3.5" /> {r.error ?? "Couldn't read this message"}</p>
                          <p className="text-xs text-muted-foreground line-clamp-2">{r.text}</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_120px] gap-2">
                          <Select value={r.clientId ?? ""} onValueChange={(v) => chooseClient(i, v)} disabled={locked}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Pick client" /></SelectTrigger>
                            <SelectContent>
                              {r.candidates.map((c) => (
                                <SelectItem key={`c-${c.client_id}`} value={c.client_id}>
                                  ⭐ {c.client_name} ({c.client_code}) — {c.reason}
                                </SelectItem>
                              ))}
                              {clients.filter((c) => !r.candidates.some((cd) => cd.client_id === c.id)).map((c) => (
                                <SelectItem key={c.id} value={c.id}>{c.name} ({c.client_code})</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Select value={r.loanId ?? ""} onValueChange={(v) => update(i, { loanId: v })} disabled={locked || !r.clientId}>
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder={r.clientId ? (loans && loans.length === 0 ? "No active loan" : "Pick loan") : "Loan"} />
                            </SelectTrigger>
                            <SelectContent>
                              {(loans ?? []).map((l) => (
                                <SelectItem key={l.id} value={l.id}>{l.status} · owes {kes(l.outstanding)}</SelectItem>
                              ))}
                              {!loans && r.loanId && (
                                <SelectItem value={r.loanId}>
                                  owes {kes(r.candidates.find((c) => c.loan_id === r.loanId)?.outstanding ?? 0)}
                                </SelectItem>
                              )}
                            </SelectContent>
                          </Select>
                          <Input
                            type="number"
                            className="h-8 text-xs"
                            value={r.amount || ""}
                            onChange={(e) => update(i, { amount: Number(e.target.value) || 0 })}
                            disabled={locked}
                            aria-label="Amount"
                          />
                        </div>
                      )}
                      {r.status === "failed" && r.message && (
                        <p className="text-xs text-destructive">{r.message}</p>
                      )}
                      {!r.clientId && r.parsed && !r.duplicate && r.status !== "posted" && (
                        <p className="text-xs text-warning">No client matched — pick one.</p>
                      )}
                    </div>
                    {r.status === "posting" && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {rows ? (
            <>
              <Button variant="outline" onClick={() => { setRows(null); setText(""); }} disabled={posting}>
                Paste more
              </Button>
              {!allDone && (
                <Button onClick={handlePostAll} disabled={posting || toPost.length === 0}>
                  {posting && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                  Post {toPost.length} payment{toPost.length === 1 ? "" : "s"} ({kes(totalToPost)})
                </Button>
              )}
              {allDone && <Button onClick={() => setOpen(false)}>Done</Button>}
            </>
          ) : (
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
