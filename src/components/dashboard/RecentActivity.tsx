import { CheckCircle2, Clock, AlertCircle, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

const activities = [
  {
    id: 1,
    type: "disbursement",
    message: "Loan KES 25,000 disbursed to Mary Wanjiku",
    time: "5 min ago",
    icon: CheckCircle2,
    iconColor: "text-success",
    bgColor: "bg-success/10",
  },
  {
    id: 2,
    type: "application",
    message: "New MSME loan application from John Kamau",
    time: "12 min ago",
    icon: Clock,
    iconColor: "text-info",
    bgColor: "bg-info/10",
  },
  {
    id: 3,
    type: "overdue",
    message: "Loan #L-2024-0156 marked overdue",
    time: "1 hour ago",
    icon: AlertCircle,
    iconColor: "text-destructive",
    bgColor: "bg-destructive/10",
  },
  {
    id: 4,
    type: "repayment",
    message: "Repayment KES 3,500 received from Peter Ochieng",
    time: "2 hours ago",
    icon: CheckCircle2,
    iconColor: "text-success",
    bgColor: "bg-success/10",
  },
];

export function RecentActivity() {
  return (
    <div className="metric-card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-medium text-muted-foreground">
          Recent Activity
        </h3>
        <button className="text-xs text-primary font-medium flex items-center gap-1 hover:underline">
          View all <ArrowRight className="w-3 h-3" />
        </button>
      </div>
      <div className="space-y-4">
        {activities.map((activity) => (
          <div key={activity.id} className="flex items-start gap-3 animate-fade-in">
            <div
              className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0",
                activity.bgColor
              )}
            >
              <activity.icon className={cn("w-4 h-4", activity.iconColor)} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm text-foreground">{activity.message}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {activity.time}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
