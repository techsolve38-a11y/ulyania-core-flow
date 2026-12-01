import { useEffect, useState } from "react";
import { Wallet, Users, AlertTriangle, TrendingUp, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MetricCard } from "@/components/dashboard/MetricCard";
import { LoanStatusChart } from "@/components/dashboard/LoanStatusChart";
import { RecentActivity } from "@/components/dashboard/RecentActivity";
import { CollectionsOverview } from "@/components/dashboard/CollectionsOverview";
import { DueToday } from "@/components/dashboard/DueToday";
import { WeeklySchedule } from "@/components/dashboard/WeeklySchedule";
import { PortfolioRisk } from "@/components/dashboard/PortfolioRisk";
import { usePortfolioRisk } from "@/hooks/usePortfolioRisk";
import { supabase } from "@/integrations/supabase/client";
import { RecordCashCollectionDialog } from "@/components/collections/RecordCashCollectionDialog";
import { PastePaymentDialog } from "@/components/payments/PastePaymentDialog";
import { PendingApprovals } from "@/components/dashboard/PendingApprovals";
import { PendingRestructures } from "@/components/dashboard/PendingRestructures";
import { useCurrentUser } from "@/hooks/useCurrentUser";

const fmtKES = (n: number) =>
  `KES ${Math.round(n).toLocaleString("en-KE")}`;

export default function Dashboard() {
  const [userName, setUserName] = useState("");
  const [userRole, setUserRole] = useState("");
  const [userInitials, setUserInitials] = useState("");
  const queryClient = useQueryClient();
  const { user: currentUser } = useCurrentUser();
  const canPostPayments = currentUser?.role === "admin" || currentUser?.role === "back_office";
  const { data: risk } = usePortfolioRisk();

  useEffect(() => {
    const loadUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const name = user.user_metadata?.full_name || user.email || "User";
      setUserName(name);
      setUserInitials(name.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2));
      const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      const role = roles?.[0]?.role || "user";
      const roleLabels: Record<string, string> = {
        admin: "Admin",
        back_office: "Back Office",
        field_officer: "Field Officer",
        user: "Client",
      };
      setUserRole(roleLabels[role] || role);
    };
    loadUser();
  }, []);

  // Realtime: refresh metrics when loans/transactions/applications change
  useEffect(() => {
    const channel = supabase
      .channel("dashboard-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "loans" }, () => {
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => {
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "loan_applications" }, () => {
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "clients" }, () => {
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  const { data: metrics } = useQuery({
    queryKey: ["dashboard", "metrics"],
    queryFn: async () => {
      const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
      const thirtyAgo = new Date(); thirtyAgo.setDate(thirtyAgo.getDate() - 30);

      const [loansRes, clientsRes, appsPendingRes, appsTodayRes, txTodayRes, txMonthRes, loansTodayRes, loansOverdueTodayRes] = await Promise.all([
        supabase.from("loans").select("status, outstanding_principal, outstanding_interest, outstanding_penalty, total_due, due_date, disbursed_at, principal"),
        supabase.from("clients").select("id", { count: "exact", head: true }),
        supabase.from("loan_applications").select("id", { count: "exact", head: true }).in("status", ["applied", "pending", "under_review"]),
        supabase.from("loan_applications").select("id", { count: "exact", head: true }).gte("created_at", todayStart.toISOString()),
        supabase.from("transactions").select("credit, transaction_date, match_status").gte("transaction_date", todayStart.toISOString()),
        supabase.from("transactions").select("credit").gte("transaction_date", thirtyAgo.toISOString()).eq("match_status", "posted").gt("credit", 0),
        supabase.from("loans").select("principal").gte("disbursed_at", todayStart.toISOString()),
        supabase.from("loans").select("id", { count: "exact", head: true }).eq("status", "overdue").gte("updated_at", todayStart.toISOString()),
      ]);

      for (const result of [loansRes, clientsRes, appsPendingRes, appsTodayRes, txTodayRes, txMonthRes, loansTodayRes, loansOverdueTodayRes]) {
        if (result.error) throw result.error;
      }
      const loans = loansRes.data ?? [];
      const activePortfolio = loans
        .filter(l => l.status === "active" || l.status === "overdue")
        .reduce((s, l) => s + Number(l.outstanding_principal || 0) + Number(l.outstanding_interest || 0) + Number(l.outstanding_penalty || 0), 0);

      const now = Date.now();
      const par30Outstanding = loans
        .filter(l => l.due_date && (now - new Date(l.due_date).getTime()) > 30 * 86400000)
        .reduce((s, l) => s + Number(l.outstanding_principal || 0) + Number(l.outstanding_interest || 0), 0);
      const par30Pct = activePortfolio > 0 ? (par30Outstanding / activePortfolio) * 100 : 0;

      const collected30 = (txMonthRes.data ?? []).reduce((s, t: any) => s + Number(t.credit || 0), 0);
      const disbursedToday = (loansTodayRes.data ?? []).reduce((s, l: any) => s + Number(l.principal || 0), 0);
      const collectedToday = (txTodayRes.data ?? [])
        .filter((t: any) => t.match_status === "posted" && Number(t.credit || 0) > 0)
        .reduce((s, t: any) => s + Number(t.credit || 0), 0);

      return {
        activePortfolio,
        activeClients: clientsRes.count ?? 0,
        par30Pct,
        collected30,
        disbursedToday,
        collectedToday,
        newAppsToday: appsTodayRes.count ?? 0,
        pendingApproval: appsPendingRes.count ?? 0,
        newlyOverdue: loansOverdueTodayRes.count ?? 0,
      };
    },
  });

  return (
    <div className="space-y-6">
      <div className="page-header flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">
            Welcome back, {userName || "..."} • {userRole || "Loading..."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPostPayments && (
            <PastePaymentDialog onPosted={() => queryClient.invalidateQueries({ queryKey: ["dashboard"] })} />
          )}
          <RecordCashCollectionDialog onSubmitted={() => queryClient.invalidateQueries({ queryKey: ["dashboard"] })} />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Active Portfolio"
          value={metrics ? fmtKES(metrics.activePortfolio) : "—"}
          change="Outstanding across active & overdue loans"
          changeType="positive"
          icon={Wallet}
        />
        <MetricCard
          title="Total Clients"
          value={metrics ? String(metrics.activeClients) : "—"}
          change="Registered in the system"
          changeType="positive"
          icon={Users}
        />
        <MetricCard
          title="PAR > 30 Days"
          value={risk ? `${risk.par30.toFixed(1)}%` : "—"}
          change={risk ? `PAR 7: ${risk.par7.toFixed(1)}% • PAR 90: ${risk.par90.toFixed(1)}%` : "Share of portfolio over 30 days overdue"}
          changeType={risk && risk.par30 > 10 ? "negative" : "positive"}
          icon={AlertTriangle}
          iconColor="text-warning"
        />
        <MetricCard
          title="Collected (30d)"
          value={metrics ? fmtKES(metrics.collected30) : "—"}
          change="Posted payments in last 30 days"
          changeType="positive"
          icon={TrendingUp}
          iconColor="text-success"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <DueToday />
        <WeeklySchedule />
        <PortfolioRisk />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CollectionsOverview />
        <LoanStatusChart />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <RecentActivity />
        </div>

        <div className="space-y-4">
          {canPostPayments && <PendingRestructures isAdmin={currentUser?.role === "admin"} />}
          {canPostPayments && <PendingApprovals />}

          <div className="metric-card">
            <h3 className="text-sm font-medium text-muted-foreground mb-4">Today's Summary</h3>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Disbursed</span>
                <div className="flex items-center gap-1 text-success">
                  <ArrowUpRight className="w-4 h-4" />
                  <span className="font-semibold">{metrics ? fmtKES(metrics.disbursedToday) : "—"}</span>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Collected</span>
                <div className="flex items-center gap-1 text-success">
                  <ArrowDownRight className="w-4 h-4" />
                  <span className="font-semibold">{metrics ? fmtKES(metrics.collectedToday) : "—"}</span>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">New Applications</span>
                <span className="font-semibold text-foreground">{metrics?.newAppsToday ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Pending Approval</span>
                <span className="font-semibold text-warning">{metrics?.pendingApproval ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Newly Overdue</span>
                <span className="font-semibold text-destructive">{metrics?.newlyOverdue ?? "—"}</span>
              </div>
            </div>
          </div>

          <div className="metric-card">
            <h3 className="text-sm font-medium text-muted-foreground mb-3">Logged In As</h3>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <span className="text-sm font-medium text-primary">{userInitials || "..."}</span>
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">{userName || "Loading..."}</p>
                <p className="text-xs text-muted-foreground">{userRole}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
