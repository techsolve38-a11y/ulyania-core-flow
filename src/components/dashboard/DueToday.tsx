import { useNavigate } from "react-router-dom";
import { CalendarClock } from "lucide-react";
import { useDueSchedule } from "@/hooks/useDueSchedule";
import { Badge } from "@/components/ui/badge";

const fmt = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;

export function DueToday() {
  const navigate = useNavigate();
  const { data, isLoading } = useDueSchedule();
  const rows = data?.dueToday ?? [];
  const overdue = data?.overdue ?? [];
  const total = rows.reduce((s, r) => s + r.amount, 0);

  return (
    <div className="metric-card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <CalendarClock className="w-4 h-4" /> Due Today
        </h3>
        <span className="text-sm font-semibold text-foreground">{fmt(total)}</span>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No repayments due today</p>
      ) : (
        <div className="divide-y divide-border">
          {rows.map((r, i) => (
            <button
              key={`${r.loanId}-${i}`}
              onClick={() => navigate(`/loans/${r.loanId}`)}
              className="w-full flex items-center justify-between gap-3 py-2.5 text-left hover:bg-muted/50 rounded px-1 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{r.clientName}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {r.clientCode} • {r.loanType}
                </p>
                {r.carried ? (
                  <p className="text-[11px] text-warning truncate">incl. {fmt(r.carried)} from earlier weeks</p>
                ) : null}
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-semibold text-foreground">{fmt(r.amount)}</p>
                <p className="text-xs text-muted-foreground">{fmt(r.outstanding)} outstanding</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {overdue.length > 0 && (
        <div className="mt-4 pt-3 border-t border-border">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-muted-foreground">Missed earlier</span>
            <Badge variant="destructive">{overdue.length}</Badge>
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {overdue.slice(0, 8).map((r, i) => (
              <button
                key={`${r.loanId}-od-${i}`}
                onClick={() => navigate(`/loans/${r.loanId}`)}
                className="w-full flex items-center justify-between gap-3 text-left hover:bg-muted/50 rounded px-1 py-1 transition-colors"
              >
                <span className="text-xs text-foreground truncate">{r.clientName}</span>
                <span className="text-xs text-destructive shrink-0">
                  {fmt(r.amount)} •{" "}
                  {Math.max(1, Math.round((Date.now() - r.date.getTime()) / 86400000))}d late
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
