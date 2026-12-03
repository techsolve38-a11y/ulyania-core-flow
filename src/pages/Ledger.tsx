import { ReversePaymentButton } from "@/components/payments/ReversePaymentButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight, BookOpen, Filter, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const kes = (value: number) => `KES ${Number(value || 0).toLocaleString("en-KE")}`;

export default function Ledger() {
  const [range, setRange] = useState("today");
  const [type, setType] = useState("all");
  const { data: entries = [], isLoading, isError } = useQuery({
    queryKey: ["ledger", range],
    queryFn: async () => {
      const from = new Date();
      from.setHours(0, 0, 0, 0);
      if (range === "week") from.setDate(from.getDate() - 6);
      if (range === "month") from.setDate(from.getDate() - 29);
      const { data, error } = await supabase
        .from("transactions")
        .select("id, transaction_date, description, debit, credit, fee_amount, loan_id, reversal_of, match_reason, match_status, reversal_reason, payment_provider")
        .in("match_status", ["posted", "reversed"])
        .gte("transaction_date", from.toISOString())
        .order("transaction_date", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data || [];
    },
  });

  const filtered = useMemo(() => entries.filter((entry) => {
    if (type === "all") return true;
    if (type === "disbursement") return Number(entry.debit || 0) > 0 && !entry.reversal_of;
    if (type === "repayment") return Number(entry.credit || 0) > 0 && !entry.reversal_of;
    return !!entry.reversal_of;
  }), [entries, type]);
  // Totals count live entries only; reversed payments and their reversal lines cancel out.
  const live = entries.filter((e) => e.match_status === "posted");
  const inflows = live.reduce((sum, entry) => sum + Number(entry.credit || 0), 0);
  const feesIn = live.reduce((sum, entry) => sum + Number(entry.fee_amount || 0), 0);
  const outflows = live.reduce((sum, entry) => sum + Number(entry.debit || 0), 0);
  const { user: currentUser } = useCurrentUser();

  return (
    <div className="space-y-6">
      <div className="page-header"><h1 className="page-title">General Ledger</h1><p className="page-subtitle">Immutable posted transaction history</p></div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="metric-card"><div className="flex items-center gap-2 text-success mb-2"><ArrowDownRight className="w-4 h-4" /><span className="text-xs font-medium uppercase">Total inflows</span></div><p className="text-2xl font-semibold">{kes(inflows)}</p>{feesIn > 0 && <p className="text-xs text-muted-foreground mt-1">Repayments {kes(inflows - feesIn)} · fees {kes(feesIn)}</p>}</div>
        <div className="metric-card"><div className="flex items-center gap-2 text-destructive mb-2"><ArrowUpRight className="w-4 h-4" /><span className="text-xs font-medium uppercase">Total outflows</span></div><p className="text-2xl font-semibold">{kes(outflows)}</p></div>
        <div className="metric-card"><div className="flex items-center gap-2 text-info mb-2"><BookOpen className="w-4 h-4" /><span className="text-xs font-medium uppercase">Entries</span></div><p className="text-2xl font-semibold">{entries.length}</p></div>
      </div>
      <div className="flex flex-col sm:flex-row gap-3">
        <Select value={range} onValueChange={setRange}><SelectTrigger className="w-full sm:w-[160px]"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="today">Today</SelectItem><SelectItem value="week">Last 7 days</SelectItem><SelectItem value="month">Last 30 days</SelectItem></SelectContent></Select>
        <Select value={type} onValueChange={setType}><SelectTrigger className="w-full sm:w-[180px]"><Filter className="w-4 h-4 mr-2" /><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All entries</SelectItem><SelectItem value="disbursement">Disbursements</SelectItem><SelectItem value="repayment">Repayments</SelectItem><SelectItem value="reversal">Reversals</SelectItem></SelectContent></Select>
      </div>
      <div className="bg-card rounded-lg border border-border overflow-hidden"><div className="overflow-x-auto"><table className="data-table"><thead className="bg-muted/50"><tr><th>Date &amp; time</th><th>Reference</th><th>Description</th><th>Type</th><th className="text-right">Amount (KES)</th>{currentUser?.role === "admin" && <th />}</tr></thead><tbody>
        {isLoading ? <tr><td colSpan={6} className="text-center py-10"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></td></tr> : isError ? <tr><td colSpan={6} className="text-center py-10 text-destructive">Could not load ledger entries.</td></tr> : filtered.length === 0 ? <tr><td colSpan={6} className="text-center py-10 text-muted-foreground">No posted entries in this period.</td></tr> : filtered.map((entry) => {
          const credit = Number(entry.credit || 0); const debit = Number(entry.debit || 0);
          return <tr key={entry.id} className={entry.match_status === "reversed" ? "opacity-50" : undefined} title={entry.reversal_reason ? `Reversed: ${entry.reversal_reason}` : undefined}><td className="text-muted-foreground text-xs whitespace-nowrap">{new Date(entry.transaction_date).toLocaleString("en-KE")}</td><td className="font-mono text-xs">{entry.id.slice(0, 8)}</td><td>{entry.description || entry.match_reason || "Transaction"}</td><td className="text-sm">{entry.reversal_of ? "Reversal" : entry.match_status === "reversed" ? "Reversed payment" : credit > 0 ? (Number(entry.fee_amount || 0) >= credit - 0.009 ? "Fee payment" : "Repayment") : "Disbursement"}</td><td className="text-right font-medium tabular-nums">{(credit || debit).toLocaleString()}{Number(entry.fee_amount || 0) > 0 && Number(entry.fee_amount) < credit - 0.009 && <span className="block text-xs font-normal text-muted-foreground">incl. fees {Number(entry.fee_amount).toLocaleString()}</span>}</td>{currentUser?.role === "admin" && <td className="text-right">{entry.match_status === "posted" && !entry.reversal_of && credit > 0 && entry.payment_provider !== "client_credit" && <ReversePaymentButton transactionId={entry.id} amount={credit} description={entry.description} />}</td>}</tr>;
        })}
      </tbody></table></div></div>
      <p className="text-xs text-muted-foreground text-center">Only posted entries appear here. Corrections must use offset or reversal entries.</p>
    </div>
  );
}