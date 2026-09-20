import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, ShieldAlert } from "lucide-react";
import { usePortfolioRisk, type ArrearsLoanDetail } from "@/hooks/usePortfolioRisk";
import { ARREARS_BUCKETS, ARREARS_LABELS, type ArrearsBucket } from "@/lib/arrears";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const fmt = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;

function overdueLabel(days: number): string {
  if (days < 31) return `${days} day${days === 1 ? "" : "s"}`;
  const months = Math.floor(days / 30);
  const rem = days % 30;
  return `${months} mo${rem > 0 ? ` ${rem}d` : ""} (${days} days)`;
}

export function PortfolioRisk() {
  const { data, isLoading } = usePortfolioRisk();
  const [selected, setSelected] = useState<ArrearsBucket | null>(null);

  const pars = [
    { label: "PAR 7", pct: data?.par7 ?? 0, amount: data?.par7Amount ?? 0 },
    { label: "PAR 30", pct: data?.par30 ?? 0, amount: data?.par30Amount ?? 0 },
    { label: "PAR 90", pct: data?.par90 ?? 0, amount: data?.par90Amount ?? 0 },
  ];

  const selectedLoans: ArrearsLoanDetail[] = selected
    ? (data?.details ?? []).filter((d) => d.bucket === selected && d.days > 0)
    : [];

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

          <p className="text-xs font-medium text-muted-foreground mb-2">
            Arrears aging — missed repayments + penalties. Tap a row to see who
          </p>
          <div className="space-y-1.5">
            {ARREARS_BUCKETS.map((b) => {
              const row = data?.aging[b] ?? { count: 0, amount: 0 };
              return (
                <button
                  key={b}
                  type="button"
                  onClick={() => setSelected(b)}
                  disabled={row.count === 0}
                  className={cn(
                    "w-full flex items-center justify-between text-sm rounded-md px-2 py-1.5 -mx-2 transition-colors",
                    row.count > 0 ? "hover:bg-muted/60 cursor-pointer" : "opacity-60 cursor-default",
                  )}
                >
                  <span className="text-foreground flex items-center gap-1">
                    {ARREARS_LABELS[b]}{" "}
                    <span className="text-xs text-muted-foreground">
                      ({row.count} {row.count === 1 ? "loan" : "loans"})
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className={cn("font-medium", row.amount > 0 ? "text-destructive" : "text-muted-foreground")}>
                      {fmt(row.amount)}
                    </span>
                    {row.count > 0 && <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selected ? ARREARS_LABELS[selected] : ""} arrears</DialogTitle>
            <DialogDescription>
              {selectedLoans.length} {selectedLoans.length === 1 ? "loan" : "loans"} in this category —{" "}
              {fmt(selectedLoans.reduce((s, l) => s + l.arrears, 0))} in arrears (missed repayments + penalties)
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {selectedLoans.map((l) => (
              <Link
                key={l.id}
                to={`/loans/${l.id}`}
                className="block rounded-lg border border-border p-3 hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">{l.clientName}</p>
                    <p className="text-xs text-muted-foreground">{l.clientCode}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold text-destructive">{fmt(l.arrears)}</p>
                    <p className="text-xs text-muted-foreground">
                      {overdueLabel(l.days)} late
                      {l.penalty > 0 && ` • incl. ${fmt(l.penalty)} penalty`}
                    </p>
                    <p className="text-xs text-muted-foreground">{fmt(l.outstanding)} total balance</p>
                  </div>
                </div>
              </Link>
            ))}
            {selectedLoans.length === 0 && (
              <p className="text-sm text-muted-foreground">No loans in this category.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
