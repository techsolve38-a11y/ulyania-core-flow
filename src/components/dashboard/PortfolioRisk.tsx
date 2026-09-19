import { ShieldAlert } from "lucide-react";
import { usePortfolioRisk } from "@/hooks/usePortfolioRisk";
import { ARREARS_BUCKETS, ARREARS_LABELS } from "@/lib/arrears";
import { cn } from "@/lib/utils";

const fmt = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;

export function PortfolioRisk() {
  const { data, isLoading } = usePortfolioRisk();

  const pars = [
    { label: "PAR 7", pct: data?.par7 ?? 0, amount: data?.par7Amount ?? 0 },
    { label: "PAR 30", pct: data?.par30 ?? 0, amount: data?.par30Amount ?? 0 },
    { label: "PAR 90", pct: data?.par90 ?? 0, amount: data?.par90Amount ?? 0 },
  ];

  return (
    <div className="metric-card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <ShieldAlert className="w-4 h-4" /> Portfolio at Risk
        </h3>
        <span className="text-xs text-muted-foreground">{data ? fmt(data.portfolio) : "—"} outstanding</span>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 mb-4">
            {pars.map((p) => (
              <div key={p.label} className="rounded-lg bg-muted/50 p-2">
                <p className="text-xs text-muted-foreground">{p.label}</p>
                <p className={cn("text-lg font-semibold", p.pct > 10 ? "text-destructive" : "text-foreground")}>
                  {p.pct.toFixed(1)}%
                </p>
                <p className="text-xs text-muted-foreground">{fmt(p.amount)}</p>
              </div>
            ))}
          </div>

          <p className="text-xs font-medium text-muted-foreground mb-2">Arrears aging</p>
          <div className="space-y-1.5">
            {ARREARS_BUCKETS.map((b) => {
              const row = data?.aging[b] ?? { count: 0, amount: 0 };
              return (
                <div key={b} className="flex items-center justify-between text-sm">
                  <span className="text-foreground">
                    {ARREARS_LABELS[b]}{" "}
                    <span className="text-xs text-muted-foreground">
                      ({row.count} {row.count === 1 ? "loan" : "loans"})
                    </span>
                  </span>
                  <span className={cn("font-medium", row.amount > 0 ? "text-destructive" : "text-muted-foreground")}>
                    {fmt(row.amount)}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
