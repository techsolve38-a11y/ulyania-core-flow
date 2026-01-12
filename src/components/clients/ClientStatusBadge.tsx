import { cn } from "@/lib/utils";

type ClientStatus = "new" | "active" | "trusted" | "loyal" | "delinquent" | "blocked";

interface ClientStatusBadgeProps {
  status: ClientStatus;
}

const statusConfig: Record<ClientStatus, { label: string; className: string }> = {
  new: { label: "New", className: "status-new" },
  active: { label: "Active", className: "status-active" },
  trusted: { label: "Trusted", className: "status-trusted" },
  loyal: { label: "Loyal", className: "status-loyal" },
  delinquent: { label: "Delinquent", className: "status-delinquent" },
  blocked: { label: "Blocked", className: "status-blocked" },
};

export function ClientStatusBadge({ status }: ClientStatusBadgeProps) {
  const config = statusConfig[status];
  
  return (
    <span className={cn("status-badge", config.className)}>
      {config.label}
    </span>
  );
}
