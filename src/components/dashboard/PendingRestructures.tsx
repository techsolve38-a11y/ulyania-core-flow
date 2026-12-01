import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { usePendingRestructures } from "@/hooks/useLoanRestructures";
import { kes } from "@/hooks/useLoanLimit";

/** Restructures waiting for an admin decision. Hidden when there are none. */
export function PendingRestructures({ isAdmin }: { isAdmin: boolean }) {
  const { data } = usePendingRestructures(true);
  if (!data || data.length === 0) return null;

  return (
    <div className="metric-card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-medium text-muted-foreground">Restructures awaiting approval</h3>
        <Badge variant="secondary">{data.length}</Badge>
      </div>
      <div className="space-y-3">
        {data.map((r) => (
          <Link key={r.id} to={`/loans/${r.loan_id}`} className="flex items-center justify-between gap-2 rounded-md -mx-1 px-1 py-0.5 hover:bg-muted/50">
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{r.clients?.name ?? "Client"}</p>
              <p className="text-xs text-muted-foreground truncate">
                {format(new Date(r.proposed_at), "dd MMM")} · by {r.proposed_by_name ?? "staff"}
                {r.installments?.length ? ` · ${r.installments.length} installments` : ""}
              </p>
            </div>
            <span className="text-sm font-semibold shrink-0">
              {kes(r.before_terms.new_balance ?? r.before_terms.balance)}
            </span>
          </Link>
        ))}
      </div>
      <p className="text-xs text-muted-foreground mt-3">
        {isAdmin ? "Open a loan to approve or reject." : "An admin needs to approve these."}
      </p>
    </div>
  );
}
