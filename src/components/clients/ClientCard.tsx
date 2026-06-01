import { Phone, MapPin, CreditCard, ChevronRight, UserCheck } from "lucide-react";
import { ClientStatusBadge } from "./ClientStatusBadge";
import { Link } from "react-router-dom";

interface ClientCardProps {
  client: {
    id: string;
    name: string;
    phone: string;
    location: string;
    status: "new" | "active" | "trusted" | "loyal" | "delinquent" | "blocked";
    activeLoans: number;
    totalLoans: number;
    officerName?: string | null;
  };
}

export function ClientCard({ client }: ClientCardProps) {
  return (
    <Link
      to={`/clients/${client.id}`}
      className="block bg-card rounded-lg border border-border p-4 hover:shadow-md transition-shadow animate-fade-in"
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="font-medium text-foreground">{client.name}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">ID: {client.id}</p>
        </div>
        <ClientStatusBadge status={client.status} />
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
