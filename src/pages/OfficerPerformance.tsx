import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2, Search, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { loanInstallments, loanOutstandingTotal } from "@/lib/schedule";
import { arrearsAmount, computePortfolioRisk, daysOverdue, effectiveArrearsDueDate } from "@/lib/arrears";

// ---------- periods ----------
type PeriodId = "this_week" | "last_week" | "this_month" | "last_month" | "last_30";
const PERIODS: Record<PeriodId, string> = {
  this_week: "This week",
  last_week: "Last week",
  this_month: "This month",
  last_month: "Last month",
  last_30: "Last 30 days",
};
function periodRange(id: PeriodId): { start: Date; end: Date } {
  const now = new Date();
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const monday = new Date(day0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const add = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  switch (id) {
    case "this_week": return { start: monday, end: add(monday, 7) };
    case "last_week": return { start: add(monday, -7), end: monday };
    case "this_month": return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now.getFullYear(), now.getMonth() + 1, 1) };
    case "last_month": return { start: new Date(now.getFullYear(), now.getMonth() - 1, 1), end: new Date(now.getFullYear(), now.getMonth(), 1) };
    case "last_30": return { start: add(day0, -29), end: add(day0, 1) };
  }
}

const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
const fmtDate = (d: string | Date | null) =>
  d ? new Date(d).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" }) : "—";

type Status = "paid" | "uptodate" | "partly" | "missed" | "upcoming" | "arrears" | "none";
const STATUS: Record<Status, { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "border-success/50 text-success" },
  uptodate: { label: "Up to date", cls: "border-success/50 text-success" },
  partly: { label: "Partly paid", cls: "border-warning/50 text-warning" },
  missed: { label: "Not paid", cls: "border-destructive/50 text-destructive" },
  upcoming: { label: "Due later", cls: "border-border text-muted-foreground" },
  arrears: { label: "In arrears", cls: "border-destructive/50 text-destructive" },
  none: { label: "Nothing due", cls: "border-border text-muted-foreground" },
};
const FILTERS: { id: "all" | Status | "unpaid"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "paid", label: "Paid / up to date" },
  { id: "partly", label: "Partly paid" },
  { id: "unpaid", label: "Not paid / in arrears" },
];

interface ClientRow {
  id: string; name: string; code: string; phone: string | null; officerId: string | null;
  due: number; left: number; paidTowardDue: number; overdueLeft: number;
  collected: number; fees: number; payments: number; lastPaid: string | null;
  outstanding: number; arrears: number; daysLate: number; activeLoans: number;
  disbursedCount: number; disbursedAmount: number; status: Status;
}

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

function toCsv(rows: (string | number)[][]) {
  return rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}
function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}

export default function OfficerPerformance() {
  const navigate = useNavigate();
  const { user, loading } = useCurrentUser();
  const allowed = user?.role === "admin" || user?.role === "back_office";
  const [period, setPeriod] = useState<PeriodId>("this_month");
  const [officer, setOfficer] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [search, setSearch] = useState("");

  const { data: raw, isLoading, error } = useQuery({
    queryKey: ["officer-performance-data"],
    enabled: allowed,
    queryFn: async () => {
      const [officersRes, clients, loans, apps, payments] = await Promise.all([
        supabase.functions.invoke("manage-users", { body: { action: "list_field_officers" } }),
        fetchAll<any>((a, b) => supabase.from("clients").select("id, name, client_code, phone, assigned_officer_id").range(a, b)),
        fetchAll<any>((a, b) => supabase.from("loans")
          .select("id, client_id, principal, total_due, outstanding_principal, outstanding_interest, outstanding_penalty, disbursed_at, due_date, status, loan_application_id")
          .neq("status", "reversed").range(a, b)),
        fetchAll<any>((a, b) => supabase.from("loan_applications").select("id, disbursed_loan_id, duration_weeks, loan_type").range(a, b)),
        fetchAll<any>((a, b) => supabase.from("transactions")
          .select("client_id, credit, fee_amount, transaction_date")
          .eq("match_status", "posted").gt("credit", 0).is("reversal_of", null).range(a, b)),
      ]);
      if (officersRes.error) throw officersRes.error;
      const officers = ((officersRes.data?.users ?? []) as { id: string; name: string }[]);
      return { officers, clients, loans, apps, payments };
    },
  });

  const { start, end } = periodRange(period);

  const report = useMemo(() => {
    if (!raw) return null;
    const now = new Date();
    const inPeriod = (d: Date) => d >= start && d < end;
    const appByLoan = new Map<string, any>(), appById = new Map<string, any>();
    raw.apps.forEach((a) => { if (a.disbursed_loan_id) appByLoan.set(a.disbursed_loan_id, a); appById.set(a.id, a); });

    const rows = new Map<string, ClientRow>();
    raw.clients.forEach((c) => rows.set(c.id, {
      id: c.id, name: c.name, code: c.client_code, phone: c.phone, officerId: c.assigned_officer_id,
      due: 0, left: 0, paidTowardDue: 0, overdueLeft: 0, collected: 0, fees: 0, payments: 0, lastPaid: null,
      outstanding: 0, arrears: 0, daysLate: 0, activeLoans: 0, disbursedCount: 0, disbursedAmount: 0, status: "none",
    }));

    const riskLoans: { officerId: string | null; loan: any }[] = [];
    raw.loans.forEach((l) => {
      const r = rows.get(l.client_id);
      if (!r) return;
      const app = appByLoan.get(l.id) ?? (l.loan_application_id ? appById.get(l.loan_application_id) : null);
      if (l.disbursed_at && inPeriod(new Date(l.disbursed_at))) { r.disbursedCount++; r.disbursedAmount += Number(l.principal || 0); }
      for (const it of loanInstallments(l, app)) {
        if (!inPeriod(it.date)) continue;
        r.due += it.scheduled; r.left += it.remaining;
        if (it.date < now) r.overdueLeft += it.remaining;
      }
      if (l.status === "active" || l.status === "overdue") {
        const out = loanOutstandingTotal(l);
        if (out <= 0) return;
        r.activeLoans++; r.outstanding += out;
        const arr = arrearsAmount({ ...l, duration_weeks: app?.duration_weeks, loan_type: app?.loan_type }, app, now);
        r.arrears += arr;
        const effDue = effectiveArrearsDueDate(l, { ...app, disbursed_at: l.disbursed_at, total_due: l.total_due }, now);
        if (arr > 0) r.daysLate = Math.max(r.daysLate, daysOverdue(effDue, now));
        riskLoans.push({ officerId: r.officerId, loan: { ...l, due_date: effDue, arrears_amount: arr } });
      }
    });
    raw.payments.forEach((t) => {
      const r = rows.get(t.client_id);
      if (!r) return;
      const d = new Date(t.transaction_date);
      if (!r.lastPaid || d > new Date(r.lastPaid)) r.lastPaid = t.transaction_date;
      if (!inPeriod(d)) return;
      const fee = Number(t.fee_amount || 0);
      r.collected += Number(t.credit || 0) - fee; r.fees += fee; r.payments++;
    });
    rows.forEach((r) => {
      r.paidTowardDue = Math.max(0, r.due - r.left);
      // Judged on what was due up to today; installments later in the period don't count against them yet.
      const dueSoFar = r.paidTowardDue + r.overdueLeft;
      r.status = r.due > 0
        ? r.left <= 0.5 ? "paid"
          : r.overdueLeft > 0.5 ? (r.paidTowardDue > 0.5 ? "partly" : "missed")
          : dueSoFar > 0.5 ? "uptodate" : "upcoming"
        : r.arrears > 0.5 ? "arrears" : "none";
    });

    const all = [...rows.values()];
    const officerIds = [...raw.officers.map((o) => o.id), ...(all.some((r) => !r.officerId || !raw.officers.some((o) => o.id === r.officerId)) ? ["__none__"] : [])];
    const summaries = officerIds.map((id) => {
      const mine = all.filter((r) => (id === "__none__" ? !r.officerId || !raw.officers.some((o) => o.id === r.officerId) : r.officerId === id));
      const sum = (f: (r: ClientRow) => number) => mine.reduce((s, r) => s + f(r), 0);
      const risk = computePortfolioRisk(riskLoans.filter((x) => mine.some((m) => m.id === x.loan.client_id)).map((x) => x.loan), now);
      const due = sum((r) => r.due), paid = sum((r) => r.paidTowardDue);
      const dueSoFar = sum((r) => (r.due > 0 ? r.paidTowardDue + r.overdueLeft : 0));
      return {
        id,
        name: id === "__none__" ? "No current officer" : raw.officers.find((o) => o.id === id)?.name ?? "Officer",
        clients: mine.length,
        borrowers: mine.filter((r) => r.activeLoans > 0).length,
        due, paid, left: sum((r) => r.left), overdueLeft: sum((r) => r.overdueLeft),
        rate: pct(paid, dueSoFar),
        collected: sum((r) => r.collected), fees: sum((r) => r.fees),
        disbursedCount: sum((r) => r.disbursedCount), disbursedAmount: sum((r) => r.disbursedAmount),
        outstanding: risk.portfolio, arrears: sum((r) => r.arrears), par30: risk.par30,
        paidClients: mine.filter((r) => r.status === "paid" || r.status === "uptodate").length,
        partlyClients: mine.filter((r) => r.status === "partly").length,
        unpaidClients: mine.filter((r) => r.status === "missed" || r.status === "arrears").length,
        rows: mine,
      };
    }).filter((s) => s.clients > 0 || s.id !== "__none__");
    return { summaries };
  }, [raw, start, end]);

  if (loading) return <Loader2 className="w-6 h-6 animate-spin mx-auto mt-10" />;
  if (!allowed) return <p className="text-muted-foreground mt-10 text-center">Only admins and back office can see officer performance.</p>;

  const selected = report?.summaries.find((s) => s.id === officer) ?? null;
  const q = search.trim().toLowerCase();
  const clientRows = (selected?.rows ?? [])
    .filter((r) => r.due > 0 || r.activeLoans > 0 || r.collected > 0 || r.disbursedCount > 0)
    .filter((r) => filter === "all"
      || (filter === "unpaid" ? r.status === "missed" || r.status === "arrears"
        : filter === "paid" ? r.status === "paid" || r.status === "uptodate" : r.status === filter))
    .filter((r) => !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || (r.phone ?? "").includes(q))
    .sort((a, b) => b.overdueLeft + b.arrears - (a.overdueLeft + a.arrears) || b.left - a.left || a.name.localeCompare(b.name));

  const periodLabel = `${PERIODS[period]} (${fmtDate(start)} – ${fmtDate(new Date(end.getTime() - 1))})`;

  const exportSummary = () => {
    if (!report) return;
    download(`officer-performance-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([
      ["Period", periodLabel],
      [],
      ["Officer", "Clients", "Borrowers", "Due in period", "Paid toward due", "Collection rate %", "Still to pay", "Repayments collected", "Fees collected",
        "Loans disbursed", "Amount disbursed", "Portfolio outstanding", "In arrears", "PAR30 %", "Clients paid", "Partly paid", "Not paid / in arrears"],
      ...report.summaries.map((s) => [s.name, s.clients, s.borrowers, Math.round(s.due), Math.round(s.paid), s.rate ?? "", Math.round(s.left),
        Math.round(s.collected), Math.round(s.fees), s.disbursedCount, Math.round(s.disbursedAmount), Math.round(s.outstanding),
        Math.round(s.arrears), s.par30.toFixed(1), s.paidClients, s.partlyClients, s.unpaidClients]),
    ]));
  };
  const exportClients = () => {
    if (!selected) return;
    download(`${selected.name.replace(/\W+/g, "-").toLowerCase()}-clients-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([
      ["Officer", selected.name], ["Period", periodLabel], [],
      ["Client", "Code", "Phone", "Status", "Due in period", "Paid toward due", "Still to pay", "Repayments collected", "Fees", "Last paid",
        "Outstanding", "In arrears", "Days late"],
      ...clientRows.map((r) => [r.name, r.code, r.phone ?? "", STATUS[r.status].label, Math.round(r.due), Math.round(r.paidTowardDue), Math.round(r.left),
        Math.round(r.collected), Math.round(r.fees), r.lastPaid ? fmtDate(r.lastPaid) : "", Math.round(r.outstanding), Math.round(r.arrears), r.daysLate || ""]),
    ]));
  };

  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Officer Performance</h1>
        <p className="page-subtitle">Collections, disbursements and arrears for each field officer's clients</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <Select value={period} onValueChange={(v) => setPeriod(v as PeriodId)}>
          <SelectTrigger className="w-full sm:w-[220px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(PERIODS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-3">
          <p className="text-xs text-muted-foreground">{fmtDate(start)} – {fmtDate(new Date(end.getTime() - 1))}</p>
          <Button variant="outline" size="sm" onClick={exportSummary} disabled={!report}>
            <Download className="w-4 h-4 mr-1" /> Export CSV
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : error ? (
        <p className="text-destructive text-center py-10">Couldn't load the report: {(error as Error).message}</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {report?.summaries.map((s) => (
            <button key={s.id} onClick={() => { setOfficer(s.id === officer ? null : s.id); setFilter("all"); setSearch(""); }}
              className={cn("text-left rounded-xl border bg-card p-4 transition-shadow hover:shadow-md space-y-3", officer === s.id && "ring-2 ring-primary")}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{s.clients} clients · {s.borrowers} with a loan</p>
                  {s.id === "__none__" && (
                    <p className="text-[11px] text-warning mt-0.5">Unassigned or with a former officer. Assign them on each client's page.</p>
                  )}
                </div>
                {s.rate !== null && (
                  <div className="text-right">
                    <p className={cn("text-xl font-bold", s.rate >= 90 ? "text-success" : s.rate >= 70 ? "text-warning" : "text-destructive")}>{s.rate}%</p>
                    <p className="text-[10px] text-muted-foreground">collected of due so far</p>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <Stat label="Due in period" value={kes(s.due)} />
                <Stat label="Paid toward it" value={kes(s.paid)} tone="success" />
                <Stat label="Still to pay" value={kes(s.left)} tone={s.overdueLeft > 0 ? "danger" : undefined} />
                <Stat label="Repayments received" value={kes(s.collected)} />
                <Stat label="Fees received" value={kes(s.fees)} />
                <Stat label="Disbursed" value={`${s.disbursedCount} · ${kes(s.disbursedAmount)}`} />
                <Stat label="Outstanding" value={kes(s.outstanding)} />
                <Stat label="In arrears" value={kes(s.arrears)} tone={s.arrears > 0 ? "danger" : undefined} />
                <Stat label="PAR 30" value={`${s.par30.toFixed(1)}%`} tone={s.par30 > 10 ? "danger" : undefined} />
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded-full border border-success/50 text-success px-2 py-0.5">{s.paidClients} paid / up to date</span>
                <span className="rounded-full border border-warning/50 text-warning px-2 py-0.5">{s.partlyClients} partly</span>
                <span className="rounded-full border border-destructive/50 text-destructive px-2 py-0.5">{s.unpaidClients} not paid / in arrears</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <Card>
          <CardContent className="p-0">
            <div className="p-4 border-b space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold flex items-center gap-2"><Users className="w-4 h-4" /> {selected.name}'s clients</p>
                <Button variant="outline" size="sm" onClick={exportClients}><Download className="w-4 h-4 mr-1" /> Export clients</Button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex flex-wrap gap-1">
                  {FILTERS.map((f) => (
                    <Button key={f.id} size="sm" variant={filter === f.id ? "default" : "outline"} className="h-8 text-xs" onClick={() => setFilter(f.id)}>
                      {f.label}
                    </Button>
                  ))}
                </div>
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input className="pl-9 h-8" placeholder="Search name, code or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
              </div>
            </div>
            {clientRows.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No clients here for this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left px-4 py-2 font-medium">Client</th>
                      <th className="text-left px-3 py-2 font-medium">Status</th>
                      <th className="text-right px-3 py-2 font-medium">Due</th>
                      <th className="text-right px-3 py-2 font-medium">Paid</th>
                      <th className="text-right px-3 py-2 font-medium">Left</th>
                      <th className="text-right px-3 py-2 font-medium">Received</th>
                      <th className="text-right px-3 py-2 font-medium">Last paid</th>
                      <th className="text-right px-3 py-2 font-medium">In arrears</th>
                      <th className="text-right px-4 py-2 font-medium">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {clientRows.map((r) => (
                      <tr key={r.id} className="hover:bg-muted/40 cursor-pointer" onClick={() => navigate(`/clients/${r.id}`)}>
                        <td className="px-4 py-2">
                          <p className="font-medium">{r.name}</p>
                          <p className="text-xs text-muted-foreground">{r.code}{r.phone ? ` · ${r.phone}` : ""}</p>
                        </td>
                        <td className="px-3 py-2"><Badge variant="outline" className={cn("text-[10px] whitespace-nowrap", STATUS[r.status].cls)}>{STATUS[r.status].label}</Badge></td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{r.due ? kes(r.due) : "—"}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-success">{r.paidTowardDue ? kes(r.paidTowardDue) : "—"}</td>
                        <td className={cn("px-3 py-2 text-right whitespace-nowrap", r.overdueLeft > 0.5 && "text-destructive font-medium")}>{r.left > 0.5 ? kes(r.left) : "—"}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{r.collected ? kes(r.collected) : "—"}{r.fees > 0 && <span className="block text-[10px] text-muted-foreground">+{kes(r.fees)} fees</span>}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-xs">{fmtDate(r.lastPaid)}</td>
                        <td className={cn("px-3 py-2 text-right whitespace-nowrap", r.arrears > 0.5 && "text-destructive")}>
                          {r.arrears > 0.5 ? kes(r.arrears) : "—"}
                          {r.daysLate > 0 && <span className="block text-[10px]">{r.daysLate} days late</span>}
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">{r.outstanding ? kes(r.outstanding) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">
        <b>Due in period</b>: installments falling in the period. <b>Paid toward it</b>: how much of those is paid (payments go to the
        oldest installments first). The % compares paid with what was due up to today. <b>Repayments received</b>: money received
        in the period, fees shown separately. Clients belong to the officer assigned on their client page.
      </p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "success" | "danger" }) {
  return (
    <div className="rounded-md bg-muted/50 p-2">
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className={cn("font-semibold", tone === "success" && "text-success", tone === "danger" && "text-destructive")}>{value}</p>
    </div>
  );
}
