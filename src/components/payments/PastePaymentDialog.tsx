import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, Sparkles, MessageSquareText, CheckCircle2, AlertTriangle, XCircle, FileSpreadsheet } from "lucide-react";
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
  confident?: boolean;
  split?: { loan: number; loan_fees: number; next_loan_fee: number; credit: number; fee_payment: number; fees_due: number };
}

/** Loan choice meaning "this money is fees, not a loan repayment". */
const FEE = "__fee__";

const EXPENSE_CATEGORIES = [
  "Office Supplies", "Rent", "Utilities", "Salaries", "Transport", "Communication", "Marketing",
  "Insurance", "Maintenance", "Legal & Professional", "Bank Charges", "Miscellaneous",
];

interface PayoutInfo {
  amount: number;
  phone: string | null;
  payee_name: string | null;
  mpesa_code: string | null;
  bank_ref: string | null;
  transaction_date: string | null;
  status: "disburse" | "recorded" | "no_application" | "expense";
  client: { id: string; name: string; client_code: string } | null;
  applications: { id: string; principal: number; loan_type: string | null; duration_weeks: number | null; fees_deducted: number }[];
  note: string | null;
}

interface ServerItem {
  kind?: "payment" | "payout";
  payout?: PayoutInfo;
  index: number;
  text: string;
  parsed: Parsed | null;
  source: "rules" | "ai" | "statement" | null;
  error: string | null;
  duplicate: "already_recorded" | "repeated_in_paste" | null;
  candidates: Candidate[];
}

interface StatementOther {
  kind: "payout" | "charge" | "other_credit" | "other_debit";
  details: string;
  ref: string;
  date: string;
  credit: number;
  debit: number;
  phone: string | null;
  channel: string | null;
  status: "recorded" | "new" | "not_found" | "review";
  note: string | null;
  expense_receipt?: string;
}

interface StatementInfo {
  from: string;
  to: string;
  total_credit: number;
  total_debit: number;
  others: StatementOther[];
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
  /** payouts */
  applicationId?: string | null;
  expenseCategory?: string | null;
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

// Pasted text: ai=false is a fast pass (known formats only; others come back with error "needs_ai").
// Bank statement: pass { csv }.
async function callParser(text: string, ai: boolean): Promise<ServerItem[]> {
  return (await callReader({ text, ai })).items;
}

async function callReader(payload: Record<string, unknown>): Promise<{ items: ServerItem[]; statement?: StatementInfo }> {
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
      body: JSON.stringify(payload),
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
  return { items: (body?.items ?? []) as ServerItem[], statement: body?.statement as StatementInfo | undefined };
}

/** How a payment will be split: loan repayment vs fees vs held credit. */
function SplitLine({ row, loans }: { row: Row; loans?: LoanOpt[] }) {
  const amount = row.amount;
  if (!(amount > 0)) return null;
  if (row.loanId === FEE) {
    const due = row.candidates.find((c) => c.client_id === row.clientId)?.split?.fees_due;
    return (
      <p className="text-xs text-primary">
        Fees {kes(amount)} — recorded separately, not a loan repayment
        {due != null && due > 0 && Math.abs(due - amount) >= 1 ? ` (fees due: ${kes(due)})` : ""}
      </p>
    );
  }
  const cand = row.candidates.find((c) => c.loan_id === row.loanId);
  const outstanding = loans?.find((l) => l.id === row.loanId)?.outstanding ?? cand?.outstanding ?? 0;
  if (amount <= outstanding + 0.009) return null; // all of it goes to the loan
  const sp = cand?.split && Math.abs((cand.split.loan + cand.split.loan_fees + cand.split.next_loan_fee + cand.split.credit) - amount) < 1
    ? cand.split : null;
  const parts = [`${kes(Math.min(amount, outstanding))} to the loan`];
  if (sp) {
    if (sp.loan_fees > 0) parts.push(`${kes(sp.loan_fees)} unpaid fees`);
    if (sp.next_loan_fee > 0) parts.push(`${kes(sp.next_loan_fee)} processing fee (next loan)`);
    if (sp.credit > 0) parts.push(`${kes(sp.credit)} held as credit`);
  } else {
    parts.push(`${kes(amount - outstanding)} extra → unpaid fees, then next loan's processing fee, then credit`);
  }
  return <p className="text-xs text-primary">{parts.join(" · ")}</p>;
}

/** What a payout will be recorded as: a loan disbursement or an expense. */
function PayoutControls({ row, locked, onChange }: { row: Row; locked: boolean; onChange: (p: Partial<Row>) => void }) {
  const po = row.payout!;
  if (po.status === "disburse") {
    return (
      <div className="space-y-1">
        <p className="text-xs">Loan disbursement to <span className="font-medium">{po.client?.name} ({po.client?.client_code})</span></p>
        <Select value={row.applicationId ?? ""} onValueChange={(v) => onChange({ applicationId: v, selected: true })} disabled={locked}>
          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Approved application" /></SelectTrigger>
          <SelectContent>
            {po.applications.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                Approved application · KES {a.principal.toLocaleString()} · {a.loan_type ?? "loan"}
                {a.fees_deducted ? ` (fees ${a.fees_deducted.toLocaleString()} deducted)` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {po.note && <p className="text-xs text-warning">{po.note}</p>}
      </div>
    );
  }
  if (po.status === "no_application") {
    return (
      <p className="text-xs text-warning">
        Payout to client {po.client?.name} ({po.client?.client_code}), but there's no approved application to disburse.{" "}
        <a className="underline" href={`/applications?clientId=${po.client?.id}`}>Create the application</a>, approve it, then paste this again.
      </p>
    );
  }
  // Not a client: ask which expense category it belongs to.
  return (
    <div className="space-y-1">
      <p className="text-xs">
        <span className="font-medium">{po.payee_name ?? po.phone ?? "This payee"}</span> isn't a client — record it as an expense under:
      </p>
      <Select value={row.expenseCategory ?? ""} onValueChange={(v) => onChange({ expenseCategory: v, selected: true })} disabled={locked}>
        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Choose expense category" /></SelectTrigger>
        <SelectContent>
          {EXPENSE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

export function PastePaymentDialog({ trigger, onPosted }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [posting, setPosting] = useState(false);
  const [loansByClient, setLoansByClient] = useState<Record<string, LoanOpt[]>>({});
  const [statement, setStatement] = useState<StatementInfo | null>(null);
  const [recordCharges, setRecordCharges] = useState(true);
  const [result, setResult] = useState<string | null>(null);
  const queryClient = useQueryClient();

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
    if (!open) { setText(""); setRows(null); setLoansByClient({}); setStatement(null); setResult(null); }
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
    if (it.kind === "payout" && it.payout) {
      const po = it.payout;
      const exact = po.status === "disburse" && !po.note;
      return {
        ...it,
        duplicate: it.duplicate ?? (po.status === "recorded" ? "already_recorded" : null),
        clientId: po.client?.id ?? null,
        loanId: null,
        amount: po.amount,
        applicationId: po.applications[0]?.id ?? null,
        expenseCategory: null,
        selected: !it.duplicate && exact,
        status: "ready",
        message: null,
      };
    }
    const usable = it.candidates.filter((c) => c.loan_id);
    const sure = usable.filter((c) => c.confident);
    const feeOnly = it.candidates.filter((c) => !c.loan_id && c.confident);
    const pick = sure.length === 1 ? sure[0] : usable.length === 1 ? usable[0]
      : feeOnly.length === 1 && usable.length === 0 ? feeOnly[0] : it.candidates.length === 1 ? it.candidates[0] : null;
    if (pick?.client_id) loadLoans(pick.client_id);
    // A matched client with no active loan: the money is most likely fees paid ahead of a loan.
    const loanId = pick ? (pick.loan_id ?? FEE) : null;
    return {
      ...it,
      clientId: pick?.client_id ?? null,
      loanId,
      amount: Number(it.parsed?.amount || 0),
      // Ticked only when the match is clear (a phone match, or a strong unique name match).
      selected: !it.duplicate && !!loanId && pick?.confident === true && !!it.parsed?.amount,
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

  const handleStatementFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast.error("Statement file is larger than 2 MB"); return; }
    setReading(true);
    try {
      const res = await callReader({ csv: await file.text() });
      setStatement(res.statement ?? null);
      setRows(res.items.map(toRow));
      const dup = res.items.filter((i) => i.duplicate).length;
      toast.success(`${res.items.length} client payments found${dup ? `, ${dup} already recorded` : ""}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't read the statement");
    } finally {
      setReading(false);
    }
  };

  const chooseClient = async (i: number, clientId: string) => {
    update(i, { clientId, loanId: null });
    const list = await loadLoans(clientId);
    update(i, {
      clientId,
      loanId: list[0]?.id ?? FEE,
      selected: !!rows?.[i]?.amount && !rows?.[i]?.duplicate,
      status: "ready",
      message: list[0] ? null : "No active loan — will be recorded as a fee payment (held for their next loan's fees)",
    });
  };

  const toPost = useMemo(() => (rows ?? []).filter((r) => r.selected && r.status !== "posted"), [rows]);
  const newCharges = (statement?.others ?? []).filter((o) => o.kind === "charge" && o.status === "new");
  const chargesTotal = newCharges.reduce((s, o) => s + o.debit, 0);
  const willRecordCharges = recordCharges && newCharges.length > 0;
  const totalToPost = toPost.reduce((s, r) => s + r.amount, 0);
  const allDone = !!rows && rows.every((r) => r.status === "posted" || !r.selected) && !willRecordCharges
    && (rows.length > 0 || !!statement);

  /** Payout → disburse the approved application, or record an expense. */
  const postPayout = async (r: Row): Promise<{ ok: boolean; message: string | null }> => {
    const po = r.payout!;
    const when = toInstant(po.transaction_date);
    if (po.status === "disburse") {
      const app = po.applications.find((a) => a.id === r.applicationId);
      if (!app) return { ok: false, message: "Pick the application to disburse" };
      const due = new Date(when);
      if ((app.loan_type ?? "").toLowerCase().includes("salary")) due.setMonth(due.getMonth() + 1, 2);
      else due.setDate(due.getDate() + (app.duration_weeks || 4) * 7);
      const { data: loanId, error } = await supabase.rpc("disburse_approved_loan", {
        _application_id: app.id,
        _disbursed_at: when,
        _due_date: due.toISOString(),
        _fees_paid_before_payout: true,
      });
      if (error) return { ok: false, message: error.message };
      // Keep the M-Pesa code on the disbursement so the same message is never recorded twice.
      if (po.mpesa_code && loanId) {
        await supabase.from("transactions")
          .update({ provider_transaction_id: po.mpesa_code, payment_provider: "mpesa_payout",
                    provider_payload: JSON.parse(JSON.stringify({ original_message: r.text, payout: po, tz: "eat" })) })
          .eq("loan_id", loanId as unknown as string).gt("debit", 0).is("reversal_of", null);
      }
      return { ok: true, message: `Loan disbursed to ${po.client?.name}${app.fees_deducted ? ` (KES ${app.fees_deducted.toLocaleString()} fees deducted)` : ""}` };
    }
    if (po.status === "expense") {
      if (!r.expenseCategory) return { ok: false, message: "Choose an expense category" };
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from("expenses").insert({
        expense_date: when,
        category: r.expenseCategory,
        description: `Payment to ${po.payee_name ?? po.phone ?? "unknown"}${po.phone && po.payee_name ? ` (${po.phone})` : ""}`,
        amount: po.amount,
        payment_method: "M-Pesa",
        receipt_number: po.mpesa_code,
        notes: r.text.slice(0, 500),
        created_by: user?.id ?? null,
      });
      if (error) return { ok: false, message: error.message };
      return { ok: true, message: `Recorded under Expenses → ${r.expenseCategory}` };
    }
    return { ok: false, message: po.note ?? "Nothing to record" };
  };

  const handlePostAll = async () => {
    if (!rows) return;
    setPosting(true);
    setResult(null);
    let ok = 0, failed = 0, skipped = 0;
    let chargesOk = 0;
    if (willRecordCharges) {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from("expenses").insert(newCharges.map((c) => ({
        expense_date: `${c.date}T12:00:00+03:00`,
        category: "Bank Charges",
        description: `${c.details} (statement ref ${c.ref})`,
        amount: c.debit,
        payment_method: "Bank Transfer",
        receipt_number: c.expense_receipt,
        notes: "Imported from bank statement",
        created_by: user?.id ?? null,
      })));
      if (error) toast.error(`Bank charges not recorded: ${error.message}`);
      else {
        chargesOk = newCharges.length;
        setStatement((st) => st && { ...st, others: st.others.map((o) => (o.kind === "charge" && o.status === "new" ? { ...o, status: "recorded" } : o)) });
      }
    }
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.selected || r.status === "posted") continue;
      if (r.kind === "payout" && r.payout) {
        update(i, { status: "posting", message: null });
        const res = await postPayout(r);
        if (res.ok) { ok++; update(i, { status: "posted", selected: false, message: res.message }); }
        else { failed++; update(i, { status: "failed", message: res.message }); }
        continue;
      }
      // An incomplete row never blocks the others: flag it and carry on.
      if (!r.loanId || !r.clientId || !(r.amount > 0)) {
        skipped++;
        update(i, { status: "failed", selected: false, message: "Pick a client and loan, and check the amount, then post again" });
        continue;
      }
      update(i, { status: "posting", message: null });
      const p = r.parsed;
      const parts: string[] = [];
      if (p?.mpesa_code) parts.push(`Ref ${p.mpesa_code}`);
      if (p?.transaction_date) parts.push(fmtWhen(p.transaction_date));
      const summary = p?.raw_summary || r.text.slice(0, 200);
      const common = {
        _amount: r.amount,
        _transaction_date: toInstant(p?.transaction_date),
        _description: parts.length ? `${parts.join(" • ")} — ${summary}` : summary,
        _provider_transaction_id: p?.mpesa_code || null,
        _provider_payload: JSON.parse(JSON.stringify({ parsed: p, original_message: r.text, source: r.source, tz: "eat" })),
      };
      const { error } = r.loanId === FEE
        ? await supabase.rpc("record_fee_payment", { _client_id: r.clientId!, ...common, _description: `Fees — ${common._description}` })
        : await supabase.rpc("record_manual_payment", { _loan_id: r.loanId!, ...common });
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
    if (ok || chargesOk) {
      onPosted?.();
      // Refresh every page's data (loans, clients, dashboard, ledger) so the new payments show.
      queryClient.invalidateQueries();
    }
    const parts = [
      `${ok} payment${ok === 1 ? "" : "s"} posted`,
      chargesOk ? `${chargesOk} bank charge${chargesOk === 1 ? "" : "s"} recorded` : "",
      failed ? `${failed} failed` : "",
      skipped ? `${skipped} need a client/loan` : "",
    ].filter(Boolean);
    const summary = parts.join(" · ");
    setResult(summary);
    if (failed || skipped) toast.warning(`${summary} — see the list`);
    else toast.success(summary);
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
      <DialogContent className="w-[calc(100vw-1rem)] sm:w-full sm:max-w-3xl max-h-[92vh] overflow-y-auto overflow-x-hidden p-4 sm:p-6 grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            Paste Payments
          </DialogTitle>
          <DialogDescription>
            Paste payment messages, or upload the bank statement. Payments already recorded are skipped; the rest are
            matched to clients' loans for you to check, then posted together.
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
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
              <label className={cn("inline-flex", reading && "pointer-events-none opacity-50")}>
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleStatementFile} disabled={reading} />
                <span className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm cursor-pointer hover:bg-muted">
                  <FileSpreadsheet className="w-4 h-4" /> Upload bank statement (CSV)
                </span>
              </label>
              <Button onClick={handleRead} disabled={reading || !text.trim()}>
                {reading && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                Read payments
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {result && (
              <div className="rounded-md border border-success/40 bg-success/5 p-3 text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                <span>{result}. Loan balances and client pages are updated.</span>
              </div>
            )}
            {statement && (
              <div className="rounded-md bg-muted/50 p-3 text-sm">
                <p className="font-medium">
                  Bank statement {new Date(statement.from).toLocaleDateString()} – {new Date(statement.to).toLocaleDateString()}
                </p>
                <p className="text-xs text-muted-foreground">
                  {rows.length} client payments ({rows.filter((r) => r.duplicate).length} already recorded) · money in {kes(statement.total_credit)} · money out {kes(statement.total_debit)}
                </p>
              </div>
            )}
            {statement && rows.length > 0 && rows.every((r) => r.duplicate) && (
              <p className="text-sm text-muted-foreground">Every client payment on this statement is already recorded.</p>
            )}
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
                      disabled={locked || !r.parsed || !!r.duplicate || !(r.amount > 0) || (r.kind === "payout"
                        ? !(r.payout?.status === "disburse" ? r.applicationId : r.payout?.status === "expense" ? r.expenseCategory : false)
                        : !r.loanId)}
                      onCheckedChange={(v) => update(i, { selected: !!v, status: r.status === "failed" ? "ready" : r.status, message: null })}
                      aria-label="Post this payment"
                    />
                    <div className="flex-1 min-w-0 space-y-1 break-words">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold">{r.parsed?.amount ? kes(r.parsed.amount) : "Amount?"}</span>
                        <span className="text-muted-foreground">
                          {r.source === "statement" && r.parsed?.transaction_date
                            ? new Date(`${r.parsed.transaction_date.slice(0, 10)}T12:00:00+03:00`).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" })
                            : fmtWhen(r.parsed?.transaction_date ?? null)}
                        </span>
                        {r.parsed?.mpesa_code && <span className="font-mono text-xs text-muted-foreground">{r.parsed.mpesa_code}</span>}
                        <span className="truncate">{r.parsed?.sender_name ?? r.parsed?.phone ?? ""}</span>
                        {r.source === "ai" && <Badge variant="outline" className="text-[10px]">read by AI — check</Badge>}
                        {r.kind === "payout" && <Badge variant="secondary" className="text-[10px]">Money out</Badge>}
                      </div>

                      {r.status === "posted" ? (
                        <p className="text-xs text-success flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {r.kind === "payout" && r.message ? r.message : "Posted"}</p>
                      ) : r.duplicate ? (
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {r.duplicate === "already_recorded" ? "Already recorded — skipped" : "Same code appears twice in this paste — skipped"}
                        </p>
                      ) : r.kind === "payout" && r.payout ? (
                        <PayoutControls row={r} locked={locked} onChange={(patch) => update(i, patch)} />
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
                          <Select value={r.loanId ?? ""} onValueChange={(v) => update(i, { loanId: v, selected: r.amount > 0, status: "ready", message: null })} disabled={locked || !r.clientId}>
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder={r.clientId ? (loans && loans.length === 0 ? "No active loan" : "Pick loan") : "Loan"} />
                            </SelectTrigger>
                            <SelectContent>
                              {(loans ?? []).map((l) => (
                                <SelectItem key={l.id} value={l.id}>{l.status} · owes {kes(l.outstanding)}</SelectItem>
                              ))}
                              <SelectItem value={FEE}>Fee payment (not a loan repayment)</SelectItem>
                              {!loans && r.loanId && r.loanId !== FEE && (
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
                      {r.parsed && !r.duplicate && r.status !== "posted" && r.clientId && r.loanId && (
                        <SplitLine row={r} loans={loans} />
                      )}
                      {r.status === "failed" && r.message && (
                        <p className="text-xs text-destructive">{r.message}</p>
                      )}
                      {r.status === "ready" && r.message && (
                        <p className="text-xs text-muted-foreground">{r.message}</p>
                      )}
                      {(!r.clientId || (!r.selected && r.candidates.length > 0 && !r.candidates.some((c) => c.confident))) && r.kind !== "payout" && r.parsed && !r.duplicate && r.status !== "posted" && r.status !== "failed" && (
                        <p className="text-xs text-warning">
                          {r.candidates.length > 1 ? "Several possible clients — pick the right one." : r.candidates.length === 1 ? "Possible match — check, then tick." : "No client matched — pick one."}
                        </p>
                      )}
                    </div>
                    {r.status === "posting" && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
                  </div>
                </div>
              );
            })}

            {statement && statement.others.length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-sm font-medium">Other statement lines</p>
                {statement.others.filter((o) => o.kind === "payout").map((o, k) => (
                  <div key={`p${k}`} className="flex items-start justify-between gap-2 rounded-md border px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p>
                        <span className="font-medium">Payout {kes(o.debit)}</span> · {new Date(o.date).toLocaleDateString()} · {o.channel}
                      </p>
                      {o.note && <p className="text-muted-foreground truncate">{o.note}</p>}
                    </div>
                    {o.status === "recorded"
                      ? <Badge variant="secondary" className="shrink-0">Loan recorded</Badge>
                      : <Badge variant="outline" className="shrink-0 border-warning text-warning">Not in system — check</Badge>}
                  </div>
                ))}
                {statement.others.some((o) => o.kind === "charge") && (
                  <label className="flex items-center gap-2 rounded-md border px-3 py-2 text-xs">
                    <Checkbox
                      checked={willRecordCharges}
                      disabled={newCharges.length === 0 || posting}
                      onCheckedChange={(v) => setRecordCharges(!!v)}
                    />
                    <span>
                      {newCharges.length > 0
                        ? <>Record {newCharges.length} bank charge{newCharges.length === 1 ? "" : "s"} ({kes(chargesTotal)}) under Expenses → Bank Charges</>
                        : "Bank charges on this statement are already recorded"}
                    </span>
                  </label>
                )}
                {statement.others.filter((o) => o.kind === "other_credit" || o.kind === "other_debit").map((o, k) => (
                  <div key={`o${k}`} className="rounded-md border px-3 py-2 text-xs">
                    <span className="font-medium">{o.credit ? `In ${kes(o.credit)}` : `Out ${kes(o.debit)}`}</span> · {o.details} — check by hand
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0 sticky bottom-0 -mx-4 -mb-4 px-4 sm:-mx-6 sm:-mb-6 sm:px-6 py-3 bg-background border-t">
          {rows ? (
            <>
              <Button variant="outline" onClick={() => { setRows(null); setText(""); setStatement(null); setResult(null); }} disabled={posting}>
                Paste more
              </Button>
              {!allDone && (
                <Button onClick={handlePostAll} disabled={posting || (toPost.length === 0 && !willRecordCharges)}>
                  {posting && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                  {toPost.length > 0 || !willRecordCharges
                    ? `Post ${toPost.length} ${toPost.some((r) => r.kind === "payout") ? "item" : "payment"}${toPost.length === 1 ? "" : "s"}${toPost.some((r) => r.kind === "payout") ? "" : ` (${kes(totalToPost)})`}${willRecordCharges ? " + charges" : ""}`
                    : `Record ${newCharges.length} bank charges`}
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
