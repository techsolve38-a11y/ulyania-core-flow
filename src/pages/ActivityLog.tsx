import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, History, Loader2, LogIn, Search } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";

const TYPES: Record<string, { label: string; tables: string[] }> = {
  all: { label: "Everything", tables: [] },
  payments: { label: "Payments & payouts", tables: ["transactions", "fee_payments"] },
  loans: { label: "Loans", tables: ["loans", "loan_restructures"] },
  signins: { label: "Sign-ins & sign-outs", tables: [] },
  applications: { label: "Applications", tables: ["loan_applications"] },
  clients: { label: "Clients", tables: ["clients"] },
  expenses: { label: "Expenses", tables: ["expenses"] },
  admin: { label: "Staff roles & settings", tables: ["user_roles", "app_settings"] },
};
const RANGES: Record<string, number | null> = { "7": 7, "30": 30, "90": 90, all: null };

interface LogRow {
  id: number;
  at: string;
  user_id: string | null;
  action: string;
  table_name: string;
  record_id: string | null;
  summary: string;
  changes: Record<string, unknown> | null;
  source: "live" | "reconstructed";
  email?: string | null;
}

interface SignIn { at: string; user_id: string | null; email: string | null; action: string; ip: string | null }

const SIGN_IN_LABELS: Record<string, string> = {
  login: "Signed in",
  logout: "Signed out",
  idle_logout: "Signed out automatically (inactive)",
  user_recovery_requested: "Asked for a password reset",
  user_updated_password: "Changed password",
};

const fmt = (d: string) => new Date(d).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

function toCsv(rows: string[][]) {
  return rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}
function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}

function ChangeDetails({ row }: { row: LogRow }) {
  if (!row.changes || row.action !== "updated") return null;
  const entries = Object.entries(row.changes as Record<string, { from: unknown; to: unknown }>).slice(0, 12);
  const show = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v).slice(0, 80) : String(v).slice(0, 80));
  return (
    <details className="text-xs mt-1">
      <summary className="cursor-pointer text-primary">What changed</summary>
      <div className="mt-1 space-y-0.5">
        {entries.map(([k, v]) => (
          <p key={k} className="text-muted-foreground">
            <span className="font-mono">{k}</span>: {show(v?.from)} → <span className="text-foreground">{show(v?.to)}</span>
          </p>
        ))}
      </div>
    </details>
  );
}

export default function ActivityLog() {
  const { user, loading } = useCurrentUser();
  const isAdmin = user?.role === "admin";
  const [tab, setTab] = useState<"actions" | "signins">("actions");
  const [type, setType] = useState("all");
  const [range, setRange] = useState("30");
  const [who, setWho] = useState("all");
  const [search, setSearch] = useState("");

  const since = useMemo(() => {
    const days = RANGES[range];
    return days ? new Date(Date.now() - days * 86400000).toISOString() : null;
  }, [range]);

  const { data: people = {} } = useQuery({
    queryKey: ["staff-directory"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_staff_directory");
      if (error) throw error;
      const roleLabel: Record<string, string> = { admin: "Admin", back_office: "Back Office", field_officer: "Field Officer" };
      return Object.fromEntries((data ?? []).map((p) => {
        const role = p.role ? roleLabel[p.role] ?? p.role : null;
        // A vague profile name ("Admin", "User", or the role itself) gets the email so you can tell who it is.
        const vague = !p.name || /^(admin|user|staff)$/i.test(p.name.trim()) || (role && p.name.trim().toLowerCase() === role.toLowerCase());
        const label = vague && p.email ? `${p.name} (${p.email})` : p.name;
        return [p.user_id, `${label}${p.deleted ? " — deleted account" : role ? ` · ${role}` : ""}`];
      })) as Record<string, string>;
    },
  });

  const { data: actions, isLoading: loadingActions, error: actionsError } = useQuery({
    queryKey: ["audit-log", type, since, who],
    enabled: isAdmin && tab === "actions" && type !== "signins",
    queryFn: async () => {
      let q = supabase.from("audit_log").select("*").order("at", { ascending: false }).limit(1000);
      if (since) q = q.gte("at", since);
      if (type !== "all") q = q.in("table_name", TYPES[type].tables);
      if (who !== "all") q = q.eq("user_id", who);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as LogRow[];
    },
  });

  const { data: signIns, isLoading: loadingSignIns, error: signInsError } = useQuery({
    queryKey: ["sign-ins", since],
    enabled: isAdmin && (tab === "signins" || (tab === "actions" && (type === "all" || type === "signins"))),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_sign_in_history", {
        _since: since ?? "2000-01-01T00:00:00Z",
      });
      if (error) throw error;
      return (data ?? []) as SignIn[];
    },
  });

  const name = (id: string | null, fallback?: string | null) =>
    (id && people[id]) || fallback || (id ? "Former staff member" : "System");

  const s = search.trim().toLowerCase();
  // Sign-ins are listed with everything else too, so they're not only on their own tab.
  const withSignIns = type === "all" || type === "signins";
  const signInRows: LogRow[] = withSignIns
    ? (signIns ?? []).map((r, i) => ({
        id: -(i + 1), at: r.at, user_id: r.user_id, action: r.action, table_name: "sign_in", record_id: null,
        summary: SIGN_IN_LABELS[r.action] ?? r.action, changes: null, source: "live", email: r.email,
      }))
    : [];
  const shownActions = [
    ...(type === "signins" ? [] : (actions ?? []).filter((r) => r.action !== "idle_logout")),
    ...signInRows,
  ]
    .filter((r) => who === "all" || r.user_id === who)
    .filter((r) => !s || r.summary.toLowerCase().includes(s) || name(r.user_id, r.email).toLowerCase().includes(s))
    .sort((a, b) => b.at.localeCompare(a.at));
  const shownSignIns = (signIns ?? []).filter((r) =>
    (who === "all" || r.user_id === who) && (!s || name(r.user_id, r.email).toLowerCase().includes(s) || (r.email ?? "").toLowerCase().includes(s)));

  const staffOptions = Object.entries(people).sort((a, b) => a[1].localeCompare(b[1]));

  if (loading) return <Loader2 className="w-6 h-6 animate-spin mx-auto mt-10" />;
  if (!isAdmin) {
    return <p className="text-muted-foreground mt-10 text-center">Only admins can see the activity log.</p>;
  }

  const exportCsv = () => {
    if (tab === "actions") {
      download(`activity-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([
        ["When", "Who", "What", "Area", "Recorded"],
        ...shownActions.map((r) => [fmt(r.at), name(r.user_id, r.email), r.summary, r.table_name, r.source === "live" ? "live" : "from earlier records"]),
      ]));
    } else {
      download(`sign-ins-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([
        ["When", "Who", "Email", "Event", "IP address"],
        ...shownSignIns.map((r) => [fmt(r.at), name(r.user_id, r.email), r.email ?? "", r.action, r.ip ?? ""]),
      ]));
    }
  };

  const busy = tab === "actions"
    ? (type !== "signins" && loadingActions) || (withSignIns && loadingSignIns)
    : loadingSignIns;
  const loadError = (tab === "actions" ? actionsError ?? (withSignIns ? signInsError : null) : signInsError) as Error | null;
  const count = tab === "actions" ? shownActions.length : shownSignIns.length;

  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Activity Log</h1>
        <p className="page-subtitle">What each staff member did, and when they signed in. Entries can't be edited or deleted.</p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "actions" | "signins")}>
        <TabsList>
          <TabsTrigger value="actions"><History className="w-4 h-4 mr-2" />Actions</TabsTrigger>
          <TabsTrigger value="signins"><LogIn className="w-4 h-4 mr-2" />Sign-ins</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input className="pl-10" placeholder="Search (client code, amount, M-Pesa code, name...)" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={who} onValueChange={setWho}>
          <SelectTrigger className="w-full lg:w-[200px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All staff</SelectItem>
            {staffOptions.map(([id, n]) => <SelectItem key={id} value={id}>{n}</SelectItem>)}
          </SelectContent>
        </Select>
        {tab === "actions" && (
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="w-full lg:w-[200px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(TYPES).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={range} onValueChange={setRange}>
          <SelectTrigger className="w-full lg:w-[150px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Last 7 days</SelectItem>
            <SelectItem value="30">Last 30 days</SelectItem>
            <SelectItem value="90">Last 90 days</SelectItem>
            <SelectItem value="all">All time</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={exportCsv} disabled={busy || count === 0}>
          <Download className="w-4 h-4 mr-2" /> Export CSV
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          {busy ? (
            <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
          ) : loadError ? (
            <p className="py-12 px-4 text-center text-destructive">Couldn't load this list: {loadError.message}</p>
          ) : count === 0 ? (
            <p className="py-12 text-center text-muted-foreground">Nothing in this period.</p>
          ) : tab === "actions" ? (
            <div className="divide-y divide-border">
              {shownActions.map((r) => (
                <div key={r.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4">
                  <div className="sm:w-44 shrink-0 text-xs text-muted-foreground">{fmt(r.at)}</div>
                  <div className="sm:w-48 shrink-0 text-sm font-medium">{name(r.user_id, r.email)}</div>
                  <div className={`flex-1 min-w-0 text-sm break-words ${r.table_name === "sign_in" ? "text-muted-foreground" : ""}`}>
                    {r.table_name === "sign_in" && <LogIn className="inline w-3.5 h-3.5 mr-1.5 -mt-0.5" />}
                    {r.summary}
                    {r.source === "reconstructed" && <Badge variant="outline" className="ml-2 text-[10px]">from earlier records</Badge>}
                    <ChangeDetails row={r} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {shownSignIns.map((r, i) => (
                <div key={i} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-sm">
                  <div className="sm:w-44 shrink-0 text-xs text-muted-foreground">{fmt(r.at)}</div>
                  <div className="sm:w-48 shrink-0 font-medium">{name(r.user_id, r.email)}</div>
                  <div className={`flex-1 ${r.action === "idle_logout" ? "text-muted-foreground" : ""}`}>
                    {SIGN_IN_LABELS[r.action] ?? r.action}
                  </div>
                  <div className="text-xs text-muted-foreground font-mono">{r.ip}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      {count >= 1000 && <p className="text-xs text-muted-foreground text-center">Showing the latest 1,000 — narrow the dates or filters to see older entries.</p>}
    </div>
  );
}
