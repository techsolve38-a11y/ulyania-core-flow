import { useState, useEffect } from "react";
import { Wallet, Users, AlertTriangle, TrendingUp, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { MetricCard } from "@/components/dashboard/MetricCard";
import { LoanStatusChart } from "@/components/dashboard/LoanStatusChart";
import { RecentActivity } from "@/components/dashboard/RecentActivity";
import { CollectionsOverview } from "@/components/dashboard/CollectionsOverview";
import { supabase } from "@/integrations/supabase/client";
import { RecordCashCollectionDialog } from "@/components/collections/RecordCashCollectionDialog";

export default function Dashboard() {
  const [userName, setUserName] = useState("");
  const [userRole, setUserRole] = useState("");
  const [userInitials, setUserInitials] = useState("");

  useEffect(() => {
    const loadUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const name = user.user_metadata?.full_name || user.email || "User";
      setUserName(name);
      setUserInitials(
        name.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2)
      );

      const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      const role = roles?.[0]?.role || "user";
      const roleLabels: Record<string, string> = {
        admin: "Admin",
        back_office: "Back Office",
        field_officer: "Field Officer",
      };
      setUserRole(roleLabels[role] || role);
    };
    loadUser();
  }, []);

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="page-header flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">
            Welcome back, {userName || "..."} • {userRole || "Loading..."}
          </p>
        </div>
        <RecordCashCollectionDialog />
      </div>

      {/* Key metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Active Portfolio"
          value="KES 4.2M"
          change="+12% from last month"
          changeType="positive"
          icon={Wallet}
        />
        <MetricCard
          title="Active Clients"
          value="287"
          change="+8 this week"
          changeType="positive"
          icon={Users}
        />
        <MetricCard
          title="PAR > 30 Days"
          value="5.2%"
          change="-0.3% improvement"
          changeType="positive"
          icon={AlertTriangle}
          iconColor="text-warning"
        />
        <MetricCard
          title="Collection Rate"
          value="94.6%"
          change="Above 90% target"
          changeType="positive"
          icon={TrendingUp}
          iconColor="text-success"
        />
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CollectionsOverview />
        <LoanStatusChart />
      </div>

      {/* Activity and quick actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <RecentActivity />
        </div>

        {/* Quick stats */}
        <div className="space-y-4">
          <div className="metric-card">
            <h3 className="text-sm font-medium text-muted-foreground mb-4">
              Today's Summary
            </h3>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Disbursed</span>
                <div className="flex items-center gap-1 text-success">
                  <ArrowUpRight className="w-4 h-4" />
                  <span className="font-semibold">KES 185,000</span>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Collected</span>
                <div className="flex items-center gap-1 text-success">
                  <ArrowDownRight className="w-4 h-4" />
                  <span className="font-semibold">KES 142,500</span>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">New Applications</span>
                <span className="font-semibold text-foreground">7</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Pending Approval</span>
                <span className="font-semibold text-warning">12</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Newly Overdue</span>
                <span className="font-semibold text-destructive">3</span>
              </div>
            </div>
          </div>

          <div className="metric-card">
            <h3 className="text-sm font-medium text-muted-foreground mb-3">
              Logged In As
            </h3>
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
