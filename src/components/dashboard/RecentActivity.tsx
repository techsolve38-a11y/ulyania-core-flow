import { CheckCircle2, Clock, AlertCircle, ArrowRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

type Activity = {
  id: string;
  message: string;
  time: string;
  icon: typeof CheckCircle2;
  iconColor: string;
  bgColor: string;
  at: number;
};

const relTime = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
};

export function RecentActivity() {
  const { data: activities = [], isError } = useQuery({
    queryKey: ["dashboard", "recent-activity"],
    queryFn: async (): Promise<Activity[]> => {
      const [disbursements, applications, payments, overdueLoans] = await Promise.all([
        supabase.from("loans").select("id, principal, disbursed_at, client_id").not("disbursed_at", "is", null).order("disbursed_at", { ascending: false }).limit(5),
        supabase.from("loan_applications").select("id, loan_type, created_at, client_id, clients:client_id(name)").order("created_at", { ascending: false }).limit(5),
        supabase.from("transactions").select("id, credit, transaction_date, client_id").eq("match_status", "posted").gt("credit", 0).order("transaction_date", { ascending: false }).limit(5),
        supabase.from("loans").select("id, updated_at, client_id").eq("status", "overdue").order("updated_at", { ascending: false }).limit(5),
      ]);
      for (const result of [disbursements, applications, payments, overdueLoans]) {
        if (result.error) throw result.error;
      }
      const allRows = [...(disbursements.data || []), ...(applications.data || []), ...(payments.data || []), ...(overdueLoans.data || [])] as any[];
      const ids = [...new Set(allRows.map((row) => row.client_id).filter(Boolean))] as string[];
      const clientsById = new Map<string, { name: string }>();
      if (ids.length) {
        const { data: clients, error } = await supabase.from("clients").select("id, name").in("id", ids);
        if (error) throw error;
        (clients || []).forEach((client) => clientsById.set(client.id, client));
      }

      const items: Activity[] = [];
      (disbursements.data ?? []).forEach((l: any) => {
        items.push({
          id: `disb-${l.id}`,
           message: `Loan KES ${Number(l.principal || 0).toLocaleString()} disbursed to ${clientsById.get(l.client_id)?.name ?? "client"}`,
          time: relTime(l.disbursed_at),
          icon: CheckCircle2, iconColor: "text-success", bgColor: "bg-success/10",
          at: new Date(l.disbursed_at).getTime(),
        });
      });
      (applications.data ?? []).forEach((a: any) => {
        items.push({
          id: `app-${a.id}`,
           message: `New ${a.loan_type || ""} loan application from ${a.clients?.name ?? clientsById.get(a.client_id)?.name ?? "client"}`.trim(),
          time: relTime(a.created_at),
          icon: Clock, iconColor: "text-info", bgColor: "bg-info/10",
          at: new Date(a.created_at).getTime(),
        });
      });
      (payments.data ?? []).forEach((t: any) => {
        items.push({
          id: `pay-${t.id}`,
           message: `Repayment KES ${Number(t.credit || 0).toLocaleString()} received${clientsById.get(t.client_id)?.name ? ` from ${clientsById.get(t.client_id)?.name}` : ""}`,
          time: relTime(t.transaction_date),
          icon: CheckCircle2, iconColor: "text-success", bgColor: "bg-success/10",
          at: new Date(t.transaction_date).getTime(),
        });
      });
      (overdueLoans.data ?? []).forEach((l: any) => {
        items.push({
          id: `od-${l.id}`,
           message: `Loan for ${clientsById.get(l.client_id)?.name ?? "client"} marked overdue`,
          time: relTime(l.updated_at),
          icon: AlertCircle, iconColor: "text-destructive", bgColor: "bg-destructive/10",
          at: new Date(l.updated_at).getTime(),
        });
      });

      return items.sort((a, b) => b.at - a.at).slice(0, 8);
    },
  });

  return (
    <div className="metric-card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-medium text-muted-foreground">Recent Activity</h3>
        <Link to="/loans" className="text-xs text-primary font-medium flex items-center gap-1 hover:underline">
          View all <ArrowRight className="w-3 h-3" />
        </Link>
      </div>
      <div className="space-y-4">
        {isError ? (
          <p className="text-sm text-destructive">Could not load recent activity.</p>
        ) : activities.length === 0 && (
          <p className="text-sm text-muted-foreground">No recent activity yet.</p>
        )}
        {activities.map((activity) => (
          <div key={activity.id} className="flex items-start gap-3 animate-fade-in">
            <div className={cn("w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0", activity.bgColor)}>
              <activity.icon className={cn("w-4 h-4", activity.iconColor)} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm text-foreground">{activity.message}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{activity.time}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
