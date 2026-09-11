import { cn } from "@/lib/utils";

type LoanStatus = "applied" | "approved" | "rejected" | "pending" | "active" | "overdue" | "restructured" | "closed" | "written-off" | "reversed";

interface LoanStatusBadgeProps {
  status: LoanStatus;
}

const statusConfig: Record<LoanStatus, { label: string; className: string }> = {
  applied: { label: "Applied", className: "bg-info/10 text-info" },
  approved: { label: "Approved", className: "bg-success/10 text-success" },
  rejected: { label: "Rejected", className: "bg-destructive/10 text-destructive" },
  pending: { label: "Pending Disbursement", className: "bg-warning/10 text-warning" },
  active: { label: "Active", className: "bg-success/10 text-success" },
  overdue: { label: "Overdue", className: "bg-destructive/10 text-destructive" },
  restructured: { label: "Restructured", className: "bg-purple-500/10 text-purple-600" },
  closed: { label: "Closed", className: "bg-muted text-muted-foreground" },
  "written-off": { label: "Written Off", className: "bg-muted text-muted-foreground" },
  reversed: { label: "Reversed", className: "bg-muted text-muted-foreground line-through" },
};

export function LoanStatusBadge({ status }: LoanStatusBadgeProps) {
  const config = statusConfig[status] || { label: status || "Unknown", className: "bg-muted text-muted-foreground" };
  
  return (
    <span className={cn("status-badge", config.className)}>
      {config.label}
    </span>
  );
}
