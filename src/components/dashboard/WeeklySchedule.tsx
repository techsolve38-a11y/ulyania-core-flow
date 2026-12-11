import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useDueSchedule } from "@/hooks/useDueSchedule";
import { cn } from "@/lib/utils";

const fmt = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function WeeklySchedule() {
  const navigate = useNavigate();
  const { data, isLoading } = useDueSchedule();
  const [open, setOpen] = useState<number | null>(null);

  const week = data?.week ?? [];
  const expected = week.reduce((s, d) => s + d.expected, 0);
  const collected = week.reduce((s, d) => s + d.collected, 0);
  const remaining = week.reduce((s, d) => s + d.left, 0);
  const todayKey = new Date().toDateString();

  return (
    <div className="metric-card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <CalendarDays className="w-4 h-4" /> This Week's Schedule
        </h3>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="rounded-lg bg-muted/50 p-2">
          <p className="text-xs text-muted-foreground">Expected</p>
          <p className="text-sm font-semibold text-foreground">{fmt(expected)}</p>
        </div>
        <div className="rounded-lg bg-muted/50 p-2">
          <p className="text-xs text-muted-foreground">Paid</p>
          <p className="text-sm font-semibold text-success">{fmt(collected)}</p>
        </div>
        <div className="rounded-lg bg-muted/50 p-2">
          <p className="text-xs text-muted-foreground">Remaining</p>
          <p className="text-sm font-semibold text-foreground">{fmt(remaining)}</p>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="space-y-1">
          {week.map((d, i) => {
            const isToday = d.date.toDateString() === todayKey;
            const left = d.left;
            const owing = d.entries.filter((e) => e.amount > 0).length;
            return (
              <div key={i} className={cn("rounded-lg border border-transparent", isToday && "border-primary/40 bg-primary/5")}>
                <button
                  onClick={() => setOpen(open === i ? null : i)}
                  className="w-full flex items-center justify-between gap-2 px-2 py-2 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ChevronDown
                      className={cn("w-3.5 h-3.5 text-muted-foreground transition-transform", open === i && "rotate-180")}
                    />
                    <span className={cn("text-sm", isToday ? "font-semibold text-foreground" : "text-foreground")}>
                      {DAYS[i]} {d.date.getDate()}/{d.date.getMonth() + 1}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {d.entries.length === 0
                        ? "0 clients"
                        : owing === 0
                          ? `${d.entries.length} paid`
                          : `${owing} of ${d.entries.length} still owe`}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-medium text-foreground">{fmt(d.expected)}</p>
                    <p className="text-xs text-muted-foreground">{fmt(left)} left</p>
                  </div>
                </button>

                {open === i && (
                  <div className="px-3 pb-2 space-y-1">
                    {d.entries.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Nothing scheduled</p>
                    ) : (
                      d.entries.map((e, j) => (
                        <button
                          key={`${e.loanId}-${j}`}
                          onClick={() => navigate(`/loans/${e.loanId}`)}
                          className="w-full flex items-center justify-between gap-2 text-left hover:bg-muted/50 rounded px-1 py-1"
                        >
                          <span className="text-xs text-foreground min-w-0">
                            <span className="block truncate">
                              {e.clientName} <span className="text-muted-foreground">({e.clientCode})</span>
                            </span>
                            {e.carried ? (
                              <span className="block text-[11px] text-warning">
                                incl. {fmt(e.carried)} from earlier weeks
                              </span>
                            ) : null}
                          </span>
                          {e.amount > 0 ? (
                            <span className="text-xs font-medium text-foreground shrink-0">
                              {fmt(e.amount)}{e.amount < e.scheduled - 0.5 && <span className="text-muted-foreground font-normal"> of {fmt(e.scheduled)}</span>}
                            </span>
                          ) : (
                            <span className="text-xs text-success shrink-0">Paid {fmt(e.scheduled)}</span>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
