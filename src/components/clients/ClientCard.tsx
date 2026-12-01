import { Phone, MapPin, CreditCard, ChevronRight, UserCheck, AlertTriangle, Clock } from "lucide-react";
import { ClientStatusBadge } from "./ClientStatusBadge";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

interface ClientCardProps {
  client: {
    id: string;
    name: string;
    phone: string;
    location: string;
    status: "new" | "active" | "trusted" | "loyal" | "delinquent" | "blocked";
    activeLoans: number;
    totalLoans: number;
    overdueLoans?: number;
    outstanding?: number;
    nextDueDate?: string | null;
    pendingApplications?: number;
    officerName?: string | null;
  };
}

const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;

export function ClientCard({ client }: ClientCardProps) {
  const outstanding = client.outstanding ?? 0;
  const overdue = (client.overdueLoans ?? 0) > 0;

  return (
    <Link
      to={`/clients/${client.id}`}
      className={cn(
        "block bg-card rounded-lg border border-border p-4 hover:shadow-md transition-shadow animate-fade-in",
        overdue && "border-destructive/40",
      )}
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="font-medium text-foreground">{client.name}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">ID: {client.id}</p>
        </div>
        <ClientStatusBadge status={client.status} />
      </div>

      {/* Loan position */}
      <div className="rounded-md bg-muted/50 px-3 py-2 mb-3">
        {client.activeLoans > 0 ? (
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs text-muted-foreground">Owes</span>
            <span className={cn("font-semibold", overdue ? "text-destructive" : "text-foreground")}>{kes(outstanding)}</span>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {client.totalLoans > 0 ? "No loan running" : "Has not borrowed yet"}
          </p>
        )}
        {overdue && (
          <p className="flex items-center gap-1 text-xs text-destructive mt-1">
            <AlertTriangle className="w-3 h-3" /> {client.overdueLoans} overdue
          </p>
        )}
        {!overdue && client.activeLoans > 0 && client.nextDueDate && (
          <p className="flex items-center gap-1 text-xs text-muted-foreground mt-1">
            <Clock className="w-3 h-3" /> Due {new Date(client.nextDueDate).toLocaleDateString()}
          </p>
        )}
        {(client.pendingApplications ?? 0) > 0 && (
          <p className="text-xs text-primary mt-1">{client.pendingApplications} application(s) in progress</p>
        )}
      </div>

      <div className="space-y-2 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <Phone className="w-4 h-4" />
          <span>{client.phone}</span>
        </div>
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4" />
          <span>{client.location}</span>
        </div>
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4" />
          <span>
            {client.activeLoans} active / {client.totalLoans} total loans
          </span>
        </div>
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4" />
          <span>Officer: {client.officerName || "Unassigned"}</span>
        </div>
      </div>

      <div className="flex items-center justify-end mt-4 text-primary text-sm font-medium">
        View details <ChevronRight className="w-4 h-4 ml-1" />
      </div>
    </Link>
  );
}
