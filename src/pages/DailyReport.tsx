import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Loader2, MessageCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  computeDailyFigures, eveningText, middayText, morningText,
  DUES_TARGET_CR, PREPAYMENT_TARGET_CR,
} from "@/lib/dailyReport";

type Kind = "morning" | "midday" | "evening";
const ALL = "__all__";
const NONE = "__none__";

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

const readNum = (key: string, fallback: number) => {
  try { const v = localStorage.getItem(key); return v == null ? fallback : Number(v) || 0; } catch { return fallback; }
};
const writeNum = (key: string, v: number) => { try { localStorage.setItem(key, String(v)); } catch { /* ignore */ } };

export default function DailyReport() {
  const { user, loading } = useCurrentUser();
  const isOfficer = user?.role === "field_officer";
  const isStaff = user?.role === "admin" || user?.role === "back_office";

  const [day, setDay] = useState(isoDay(new Date()));
  const [kind, setKind] = useState<Kind>(() => {
    const h = new Date().getHours();
    return h < 11 ? "morning" : h < 16 ? "midday" : "evening";
  });
  const [officer, setOfficer] = useState<string>("");

  useEffect(() => {
    if (user && !officer) setOfficer(isOfficer ? user.id : ALL);
  }, [user, isOfficer, officer]);

  const targetKey = (what: string) => `daily-report:${what}:${officer}`;
  const [targetCollection, setTargetCollection] = useState(0);
  const [targetProduction, setTargetProduction] = useState(0);
  useEffect(() => {
    if (!officer) return;
    setTargetCollection(readNum(targetKey("collection"), 0));
    setTargetProduction(readNum(targetKey("production"), 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [officer]);

  const { data: officers = [] } = useQuery({
    queryKey: ["daily-report-officers"],
    enabled: isStaff,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("manage-users", { body: { action: "list_field_officers" } });
      if (error) throw error;
      return ((data?.users ?? []) as { id: string; name: string }[]).sort((a, b) => a.name.localeCompare(b.name));
    },
  });

  const dayStart = useMemo(() => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); }, [day]);

  const { data, isLoading, error, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: ["daily-report", day],
    enabled: !!user,
    queryFn: async () => {
      const [clients, loans, apps, payments] = await Promise.all([
        fetchAll<any>((a, b) => supabase.from("clients").select("id, assigned_officer_id").range(a, b)),
        fetchAll<any>((a, b) => supabase.from("loans")
          .select("id, client_id, total_due, outstanding_principal, outstanding_interest, outstanding_penalty, disbursed_at, due_date, status, loan_application_id")
          .neq("status", "reversed").range(a, b)),
        fetchAll<any>((a, b) => supabase.from("loan_applications").select("id, disbursed_loan_id, duration_weeks, loan_type").range(a, b)),
        fetchAll<any>((a, b) => supabase.from("transactions")
          .select("loan_id, transaction_date, credit, fee_amount, allocation")
          .eq("match_status", "posted").gt("credit", 0).is("reversal_of", null).is("reversed_at", null)
          .not("loan_id", "is", null).gte("transaction_date", dayStart.toISOString()).range(a, b)),
      ]);
      return { clients, loans, apps, payments };
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const figures = useMemo(() => {
    if (!data || !officer) return null;
    const officerOf = new Map<string, string | null>(data.clients.map((c: any) => [c.id, c.assigned_officer_id]));
    const known = new Set(officers.map((o) => o.id));
    const keep = (clientId: string) => {
      if (officer === ALL) return true;
      const o = officerOf.get(clientId) ?? null;
      if (officer === NONE) return !o || (known.size > 0 && !known.has(o));
      return o === officer;
    };
    const appByLoan = new Map<string, any>(), appById = new Map<string, any>();
    data.apps.forEach((a: any) => { if (a.disbursed_loan_id) appByLoan.set(a.disbursed_loan_id, a); appById.set(a.id, a); });
    const loans = data.loans.filter((l: any) => keep(l.client_id));
    const ids = new Set(loans.map((l: any) => l.id));
    return computeDailyFigures(
      dayStart,
      loans,
      (l) => appByLoan.get(l.id) ?? (l.loan_application_id ? appById.get(l.loan_application_id) : null),
      data.payments.filter((t: any) => ids.has(t.loan_id)),
    );
  }, [data, officer, officers, dayStart]);

  const text = useMemo(() => {
    if (!figures) return "";
    if (kind === "morning") return morningText(dayStart, figures, targetCollection, targetProduction);
    if (kind === "midday") return middayText(dayStart, figures);
    return eveningText(dayStart, figures);
  }, [figures, kind, dayStart, targetCollection, targetProduction]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast.success("Report copied. Paste it in WhatsApp."); }
    catch { toast.error("Couldn't copy. Select the text and copy it by hand."); }
  };
  const whatsapp = () => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");

  if (loading) return <div className="p-6 text-muted-foreground">Loading…</div>;

  const officerName = isOfficer
    ? user?.name
    : officer === ALL ? "All officers" : officer === NONE ? "No current officer" : officers.find((o) => o.id === officer)?.name;

  return (
    <div className="space-y-4 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Daily Report</h1>
        <p className="text-sm text-muted-foreground">
          Morning, mid-day and evening reports{officerName ? ` for ${officerName}` : ""}, ready to send on WhatsApp.
        </p>
      </div>

      <Card>
        <CardContent className="pt-6 grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="report-day">Date</Label>
            <Input id="report-day" type="date" value={day} max={isoDay(new Date())} onChange={(e) => e.target.value && setDay(e.target.value)} />
          </div>
          {isStaff && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Officer</Label>
              <Select value={officer} onValueChange={setOfficer}>
                <SelectTrigger><SelectValue placeholder="Choose an officer" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All officers</SelectItem>
                  {officers.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
                  <SelectItem value={NONE}>No current officer</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)}>
        <TabsList className="grid grid-cols-3 w-full">
          <TabsTrigger value="morning">Morning</TabsTrigger>
          <TabsTrigger value="midday">Mid-day</TabsTrigger>
          <TabsTrigger value="evening">Evening</TabsTrigger>
        </TabsList>
      </Tabs>

      {kind === "morning" && (
        <Card>
          <CardContent className="pt-6 grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="t-collection">Target collection from arrears (KES)</Label>
              <Input id="t-collection" type="number" min={0} inputMode="numeric" value={targetCollection || ""}
                onChange={(e) => { const v = Number(e.target.value) || 0; setTargetCollection(v); writeNum(targetKey("collection"), v); }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-production">Production target (new loans)</Label>
              <Input id="t-production" type="number" min={0} inputMode="numeric" value={targetProduction || ""}
                onChange={(e) => { const v = Number(e.target.value) || 0; setTargetProduction(v); writeNum(targetKey("production"), v); }} />
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Target CR is {DUES_TARGET_CR}% for dues and {PREPAYMENT_TARGET_CR}% for prepayment (tomorrow's dues).
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-2">
          <CardTitle className="text-base">Report</CardTitle>
          <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {error ? (
            <p className="text-sm text-destructive">Couldn't load the figures: {(error as Error).message}</p>
          ) : isLoading || !figures ? (
            <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Working out the figures…</p>
          ) : (
            <>
              <pre className="whitespace-pre-wrap rounded-lg bg-muted/60 p-4 text-sm font-mono text-foreground">{text}</pre>
              <div className="flex flex-wrap gap-2">
                <Button onClick={copy}><Copy className="w-4 h-4 mr-1.5" /> Copy report</Button>
                <Button variant="outline" onClick={whatsapp}><MessageCircle className="w-4 h-4 mr-1.5" /> Send on WhatsApp</Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Figures as of {new Date(dataUpdatedAt).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" })}. Payments
                count once they are posted in the system.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {figures && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card><CardContent className="pt-5 space-y-1">
            <p className="text-xs text-muted-foreground">Dues collected</p>
            <p className="text-lg font-semibold">{pct(figures.collectedDues, figures.openingDues)} <span className="text-xs font-normal text-muted-foreground">target {DUES_TARGET_CR}%</span></p>
            <p className="text-xs text-muted-foreground">{kes(figures.collectedDues)} of {kes(figures.openingDues)} · {figures.clientsStillOwing} of {figures.clientsDue} clients still owe</p>
          </CardContent></Card>
          <Card><CardContent className="pt-5 space-y-1">
            <p className="text-xs text-muted-foreground">Arrears collected</p>
            <p className="text-lg font-semibold">{kes(figures.collectedArrears)}</p>
            <p className="text-xs text-muted-foreground">{targetCollection > 0 ? `${pct(figures.collectedArrears, targetCollection)} of target ${kes(targetCollection)}` : "No target set"}</p>
          </CardContent></Card>
          <Card><CardContent className="pt-5 space-y-1">
            <p className="text-xs text-muted-foreground">Prepayment collected</p>
            <p className="text-lg font-semibold">{pct(figures.prepaymentCollected, figures.openingPrepayment)} <span className="text-xs font-normal text-muted-foreground">target {PREPAYMENT_TARGET_CR}%</span></p>
            <p className="text-xs text-muted-foreground">{kes(figures.prepaymentCollected)} paid ahead · tomorrow's dues {kes(figures.openingPrepayment)}</p>
          </CardContent></Card>
        </div>
      )}
    </div>
  );
}
