import { Link } from "react-router-dom";
import { useState } from "react";
import { BarChart3, Download, FileText, TrendingUp, Users, AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ARREARS_LABELS, arrearsAmount, arrearsBucket, computePortfolioRisk, daysOverdue, effectiveArrearsDueDate, loanOutstanding } from "@/lib/arrears";

type ReportId =
  | "daily-collections"
  | "portfolio-status"
  | "par-report"
  | "arrears-aging"
  | "officer-performance"
  | "penalty-report"
  | "sms-log";

const reports: { id: ReportId; name: string; description: string; icon: any; color: string }[] = [
  { id: "daily-collections", name: "Daily Collections Report", description: "Posted repayments grouped by day", icon: TrendingUp, color: "text-success" },
  { id: "portfolio-status", name: "Portfolio Status Report", description: "Active loans with outstanding balances", icon: BarChart3, color: "text-info" },
  { id: "par-report", name: "PAR Analysis Report", description: "PAR 7, PAR 30 and PAR 90 of the outstanding portfolio", icon: AlertTriangle, color: "text-warning" },
  { id: "arrears-aging", name: "Arrears Aging Report", description: "Loans by arrears category: below 7, 7–30, above 30, above 90 days", icon: AlertTriangle, color: "text-destructive" },
  { id: "officer-performance", name: "Officer Performance Report", description: "Loans created by each user", icon: Users, color: "text-primary" },
  { id: "penalty-report", name: "Penalties Report", description: "Outstanding penalty balances by loan", icon: FileText, color: "text-destructive" },
  { id: "sms-log", name: "SMS Delivery Log", description: "SMS history (coming soon)", icon: FileText, color: "text-muted-foreground" },
];

function toCsv(rows: Record<string, any>[]): string {
  if (!rows.length) return "No data";
  const headers = Object.keys(rows[0]);
  const escape = (v: any) => {
    if (v === null || v === undefined) return "";
    const s = String(v).replace(/"/g, '""');
    return /[",\n]/.test(s) ? `"${s}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
}

function download(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Active/overdue loans with an outstanding balance, aged by missed weekly installment. */
async function agedLoans() {
  const [loansRes, appsRes] = await Promise.all([
    supabase.from("loans").select("*").in("status", ["active", "overdue"]),
    supabase.from("loan_applications").select("id, disbursed_loan_id, duration_weeks, loan_type"),
  ]);
  if (loansRes.error) throw loansRes.error;
  if (appsRes.error) throw appsRes.error;

  const appByLoan = new Map<string, any>();
  const appById = new Map<string, any>();
  (appsRes.data || []).forEach((a: any) => {
    if (a.disbursed_loan_id) appByLoan.set(a.disbursed_loan_id, a);
    appById.set(a.id, a);
  });
  const now = new Date();

  return (loansRes.data || [])
    .filter((l: any) => loanOutstanding(l) > 0)
    .map((l: any) => {
      const app = appByLoan.get(l.id) ?? (l.loan_application_id ? appById.get(l.loan_application_id) : null);
      return {
        ...l,
        due_date: effectiveArrearsDueDate(l, app, now),
        arrears_amount: arrearsAmount(l, app, now),
      };
    });
}

async function generate(id: ReportId): Promise<Record<string, any>[]> {
  switch (id) {
    case "daily-collections": {
      const { data, error } = await supabase
        .from("transactions")
        .select("posted_at, credit, client_id, loan_id, allocation")
        .eq("match_status", "posted")
        .order("posted_at", { ascending: false });
      if (error) throw error;
      return (data || []).map((t) => ({
        posted_at: t.posted_at,
        amount: t.credit,
        client_id: t.client_id,
        loan_id: t.loan_id,
        penalty: (t.allocation as any)?.penalty ?? 0,
        interest: (t.allocation as any)?.interest ?? 0,
        principal: (t.allocation as any)?.principal ?? 0,
      }));
    }
    case "portfolio-status": {
      const { data, error } = await supabase.from("loans").select("*");
      if (error) throw error;
      return (data || []) as any[];
    }
    case "par-report": {
      const loans = await agedLoans();
      const risk = computePortfolioRisk(loans);
      return [
        { metric: "Portfolio outstanding", value: Math.round(risk.portfolio), percent: "" },
        { metric: "PAR 7", value: Math.round(risk.par7Amount), percent: `${risk.par7.toFixed(2)}%` },
        { metric: "PAR 30", value: Math.round(risk.par30Amount), percent: `${risk.par30.toFixed(2)}%` },
        { metric: "PAR 90", value: Math.round(risk.par90Amount), percent: `${risk.par90.toFixed(2)}%` },
        { metric: "Below 7 days", value: Math.round(risk.aging.under7.amount), percent: `${risk.aging.under7.count} loans` },
        { metric: "7–30 days", value: Math.round(risk.aging.d7to30.amount), percent: `${risk.aging.d7to30.count} loans` },
        { metric: "Above 30 days", value: Math.round(risk.aging.over30.amount), percent: `${risk.aging.over30.count} loans` },
        { metric: "Above 90 days", value: Math.round(risk.aging.over90.amount), percent: `${risk.aging.over90.count} loans` },
      ] as any[];
    }
    case "arrears-aging": {
      const loans = await agedLoans();
      return loans
        .map((l: any) => {
          const days = daysOverdue(l.due_date);
          return {
            loan_id: l.id,
            client_code: l.client_code,
            status: l.status,
            arrears_due_date: l.due_date,
            days_overdue: days,
            arrears_category: days > 0 ? ARREARS_LABELS[arrearsBucket(days)] : "Not overdue",
            missed_repayments: Math.round(Math.max(0, Number(l.arrears_amount || 0) - Number(l.outstanding_penalty || 0))),
            penalties: Math.round(Number(l.outstanding_penalty || 0)),
            arrears_amount: Math.round(Number(l.arrears_amount || 0)),
            outstanding: Math.round(loanOutstanding(l)),
          };
        })
        .sort((a, b) => b.days_overdue - a.days_overdue) as any[];
    }
    case "officer-performance": {
      const { data, error } = await supabase
        .from("loan_applications")
        .select("created_by, status, principal");
      if (error) throw error;
      const grouped: Record<string, { user: string; count: number; total: number }> = {};
      (data || []).forEach((row: any) => {
        const k = row.created_by || "unknown";
        grouped[k] = grouped[k] || { user: k, count: 0, total: 0 };
        grouped[k].count += 1;
        grouped[k].total += Number(row.principal);
      });
      return Object.values(grouped);
    }
    case "penalty-report": {
      const { data, error } = await supabase
        .from("loans")
        .select("id, client_code, outstanding_penalty, status")
        .gt("outstanding_penalty", 0);
      if (error) throw error;
      return (data || []) as any[];
    }
    case "sms-log":
      return [];
  }
}

export default function Reports() {
  const [busy, setBusy] = useState<ReportId | null>(null);

  const handleExport = async (id: ReportId) => {
    setBusy(id);
    try {
      const rows = await generate(id);
      if (!rows.length) {
        toast.info("No data available for this report yet");
        return;
      }
      download(`${id}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows));
      toast.success("Report downloaded");
    } catch (e: any) {
      toast.error(e.message || "Failed to generate report");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Reports & Audit</h1>
        <p className="page-subtitle">Generate and download portfolio reports</p>
      </div>

      <Card className="border-primary/30">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-medium">Daily Report</p>
            <p className="text-sm text-muted-foreground">Morning, mid-day and evening officer reports (dues, arrears, prepayment, production) to send on WhatsApp</p>
          </div>
          <Button asChild size="sm"><Link to="/reports/daily">Open report</Link></Button>
        </CardContent>
      </Card>

      <Card className="border-primary/30">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-medium">Officer Performance</p>
            <p className="text-sm text-muted-foreground">Each field officer's collections, disbursements, arrears and which clients have paid</p>
          </div>
          <Button asChild size="sm"><Link to="/reports/officers">Open report</Link></Button>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {reports.map((report) => (
          <Card key={report.id} className="hover:shadow-md transition-shadow animate-fade-in">
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between">
                <div className={`w-10 h-10 rounded-lg bg-muted flex items-center justify-center ${report.color}`}>
                  <report.icon className="w-5 h-5" />
                </div>
              </div>
              <CardTitle className="text-base mt-3">{report.name}</CardTitle>
              <CardDescription className="text-sm">{report.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleExport(report.id)}
                  disabled={busy === report.id || report.id === "sms-log"}
                >
                  {busy === report.id ? (
                    <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                  ) : (
                    <Download className="w-3 h-3 mr-1" />
                  )}
                  {report.id === "sms-log" ? "Not configured" : "Export CSV"}
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
