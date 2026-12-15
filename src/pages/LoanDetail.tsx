import { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  User,
  CreditCard,
  Clock,
  Phone,
  MapPin,
  FileText,
  DollarSign,
  Loader2,
  Printer,
  Send,
  CheckCircle,
  XCircle,
  Banknote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { DeleteLoanButton } from "@/components/loans/DeleteLoanButton";
import { ReverseLoanDialog } from "@/components/loans/ReverseLoanDialog";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { Progress } from "@/components/ui/progress";
import { PostTransactionDialog } from "@/components/suspense/PostTransactionDialog";
import { DisburseLoanDialog } from "@/components/loans/DisburseLoanDialog";
import { FeeStatusCard } from "@/components/loans/FeeStatus";
import { PenaltyAdjustments } from "@/components/loans/PenaltyAdjustments";
import { AddManualRepaymentDialog } from "@/components/loans/AddManualRepaymentDialog";
import { Badge } from "@/components/ui/badge";
import { Plus, History } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { arrearsBucket, arrearsBucketClass, ARREARS_LABELS, daysOverdue } from "@/lib/arrears";
import { cn } from "@/lib/utils";
import { useApproveApplication } from "@/components/loans/useApproveApplication";
import { useLoanRestructures } from "@/hooks/useLoanRestructures";
import { RestructurePanel } from "@/components/loans/RestructurePanel";
import { LoanFeesStatus } from "@/components/loans/LoanFeesStatus";
import { ReversePaymentButton } from "@/components/payments/ReversePaymentButton";
import { ProposeRestructureDialog } from "@/components/loans/ProposeRestructureDialog";
import { Repeat } from "lucide-react";

interface LoanView {
  id: string;
  client_id: string | null;
  client_code: string | null;
  status: string;
  principal: number;
  interest_amount: number;
  processing_fee: number;
  total_due: number;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
  loan_type: string | null;
  disbursed_at: string | null;
  due_date: string | null;
  created_at: string;
  duration_weeks: number | null;
  rejection_reason: string | null;
  limit_override_by: string | null;
  restructured: boolean;
  source: "loan" | "application";
}

async function fetchLoan(id: string): Promise<LoanView | null> {
  const toLoanView = (loan: any, app?: any): LoanView => ({
    id: loan.id,
    client_id: loan.client_id,
    client_code: loan.client_code,
    status: loan.status,
    principal: Number(loan.principal),
    interest_amount: Number(loan.interest_amount),
    processing_fee: Number(loan.processing_fee),
    total_due: Number(loan.total_due),
    outstanding_principal: Number(loan.outstanding_principal),
    outstanding_interest: Number(loan.outstanding_interest),
    outstanding_penalty: Number(loan.outstanding_penalty),
    loan_type: app?.loan_type ?? null,
    disbursed_at: loan.disbursed_at,
    due_date: loan.due_date,
    created_at: loan.created_at,
    duration_weeks: app?.duration_weeks ?? null,
    rejection_reason: null,
    limit_override_by: app?.limit_override_by ?? null,
    restructured: !!loan.restructured,
    source: "loan",
  });

  // Most navigation uses the application id. Look it up first and, if it
  // points at a disbursed loan, return the loans-row view.
  const { data: app } = await supabase
    .from("loan_applications")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (app?.disbursed_loan_id) {
    const { data: loan } = await supabase
      .from("loans")
      .select("*")
      .eq("id", app.disbursed_loan_id)
      .maybeSingle();
    if (loan) return toLoanView(loan, app);
  }


  if (app) {
    return {
      id: app.id,
      client_id: app.client_id,
      client_code: app.client_code,
      status: app.status,
      principal: Number(app.principal),
      interest_amount: Number(app.interest_amount),
      processing_fee: Number(app.processing_fee),
      total_due: Number(app.total_due),
      outstanding_principal: Number(app.principal),
      outstanding_interest: Number(app.interest_amount),
      outstanding_penalty: 0,
      loan_type: app.loan_type,
      disbursed_at: null,
      due_date: null,
      created_at: app.created_at,
      duration_weeks: app.duration_weeks ?? null,
      rejection_reason: (app as any).rejection_reason ?? null,
      limit_override_by: app.limit_override_by ?? null,
      restructured: false,
      source: "application",
    };
  }

  // Fallback: the URL might already be a loans.id (direct link).
  const { data: loan } = await supabase
    .from("loans")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (loan) {
    const { data: parentApp } = await supabase
      .from("loan_applications")
      .select("loan_type, duration_weeks")
      .eq("disbursed_loan_id", loan.id)
      .maybeSingle();
    return toLoanView(loan, parentApp);
  }


  return null;
}


export default function LoanDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: currentUser } = useCurrentUser();
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [disburseOpen, setDisburseOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [acting, setActing] = useState(false);
  const [restructureOpen, setRestructureOpen] = useState(false);
  const { approve: approveApplication, approving, dialog: approveDialog } = useApproveApplication(
    currentUser?.role === "admin",
    () => {
      queryClient.invalidateQueries({ queryKey: ["loan-detail", id] });
      queryClient.invalidateQueries({ queryKey: ["loan-applications"] });
    },
  );
  const [manualOpen, setManualOpen] = useState(false);

  const { data: loan, isLoading, isError } = useQuery({
    queryKey: ["loan-detail", id],
    queryFn: () => fetchLoan(id!),
    enabled: !!id,
  });

  // Live updates: refetch when this loan row changes (e.g. overdue penalty applied)
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`loan-detail-${id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "loans", filter: `id=eq.${id}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["loan-detail", id] });
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [id, queryClient]);

  const { data: restructureData } = useLoanRestructures(loan?.id, loan?.source === "loan");
  const refreshRestructures = () => {
    queryClient.invalidateQueries({ queryKey: ["loan-restructures", loan?.id] });
    queryClient.invalidateQueries({ queryKey: ["loan-detail", id] });
    queryClient.invalidateQueries({ queryKey: ["pending-restructures"] });
  };
  const { data: client } = useQuery({
    queryKey: ["loan-client", loan?.client_id],
    queryFn: async () => {
      const { data } = await supabase
        .from("clients")
        .select("id, name, client_code, phone, location")
        .eq("id", loan!.client_id!)
        .maybeSingle();
      return data;
    },
    enabled: !!loan?.client_id,
  });

  const { data: repayments = [] } = useQuery({
    queryKey: ["repayment-history", loan?.id],
    queryFn: async () => {
      const { data: txs, error } = await supabase
        .from("transactions")
        .select("id, transaction_date, description, credit, debit, allocation, posted_by, reversal_of, match_status")
        .eq("loan_id", loan!.id)
        .order("transaction_date", { ascending: false });
      if (error) throw error;
      const rows = (txs || []).filter((t: any) => Number(t.credit) > 0);
      const reversedIds = new Set(
        (txs || []).filter((t: any) => t.reversal_of).map((t: any) => t.reversal_of)
      );
      const posterIds = Array.from(new Set(rows.map((r: any) => r.posted_by).filter(Boolean)));
      let posters: Record<string, string> = {};
      if (posterIds.length) {
        const { data: profs } = await supabase
          .from("profiles")
          .select("user_id, full_name")
          .in("user_id", posterIds);
        posters = Object.fromEntries((profs || []).map((p: any) => [p.user_id, p.full_name]));
      }
      return rows.map((r: any) => ({
        ...r,
        reversed: reversedIds.has(r.id) || !!r.reversal_of,
        posted_by_name: r.posted_by ? (posters[r.posted_by] || "—") : "—",
      }));
    },
    enabled: !!loan?.id && loan?.source === "loan",
  });

  // Live updates on transactions for this loan
  useEffect(() => {
    if (!loan?.id || loan.source !== "loan") return;
    const channel = supabase
      .channel(`loan-tx-${loan.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions", filter: `loan_id=eq.${loan.id}` },
        () => queryClient.invalidateQueries({ queryKey: ["repayment-history", loan.id] })
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [loan?.id, loan?.source, queryClient]);

  // For posting a payment, we synthesize a pending transaction the user can post via PostTransactionDialog
  const [pendingTx, setPendingTx] = useState<any>(null);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isError || !loan) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Link to="/loans">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
           <h1 className="text-2xl font-semibold">{isError ? "Could not Load Loan" : "Loan Not Found"}</h1>
        </div>
        <Card>
          <CardContent className="py-12 text-center">
            <CreditCard className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground">
               {isError ? "The loan could not be loaded. Please try again." : "The loan you're looking for doesn't exist or has been removed."}
            </p>
            <Link to="/loans">
              <Button className="mt-4">Back to Loans</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const outstanding =
    loan.outstanding_principal + loan.outstanding_interest + loan.outstanding_penalty;
  const paid = loan.total_due - outstanding;
  const progress = loan.total_due > 0 ? (paid / loan.total_due) * 100 : 0;

  const handleRecordPayment = async () => {
    if (loan.source !== "loan") {
      toast.error("This loan hasn't been disbursed yet — approve and disburse first.");
      return;
    }
    const amount = Number(payAmount);
    if (!amount || amount <= 0) {
      toast.error("Enter a valid amount");
      return;
    }

    // Insert a manual credit transaction, then open posting dialog against it
    const { data: { user } } = await supabase.auth.getUser();
    const { data: tx, error } = await supabase
      .from("transactions")
      .insert({
        transaction_date: new Date().toISOString(),
        description: `Manual payment for ${loan.client_code} — recorded in app`,
        credit: amount,
        debit: 0,
        running_balance: 0,
        match_status: "manual_matched",
        client_id: loan.client_id,
        loan_id: loan.id,
        match_confidence: 1,
        match_reason: "Manual entry from LoanDetail",
        created_by: user?.id ?? null,
      })
      .select()
      .single();

    if (error) {
      toast.error(error.message);
      return;
    }
    setPendingTx(tx);
    setPayOpen(false);
    setPayAmount("");
  };

  const handleSendReminder = async () => {
    if (!client?.phone) {
      toast.error("No client phone on file");
      return;
    }
    toast.info(`Reminder queued for ${client.phone} (SMS sender not yet configured)`);
  };

  const handlePrint = () => window.print();

  const canModify = !!currentUser && (
    currentUser.role === "admin" ||
    currentUser.role === "back_office"
  );

  // Build a weekly repayment schedule from disbursement (or today for un-disbursed apps)
  const weeks = loan.duration_weeks ?? 4;
  const installment = weeks > 0 ? loan.total_due / weeks : loan.total_due;
  const scheduleStart = loan.disbursed_at ? new Date(loan.disbursed_at) : new Date();
  let paidPool = paid;
  const schedule = Array.from({ length: weeks }, (_, i) => {
    const d = new Date(scheduleStart);
    d.setDate(d.getDate() + (i + 1) * 7);
    const applied = Math.max(0, Math.min(paidPool, installment));
    paidPool -= applied;
    const remaining = Math.max(0, installment - applied);
    const state = remaining <= 0.009 ? "paid" : applied > 0 ? "partial" : d.getTime() < Date.now() ? "missed" : "due";
    return { week: i + 1, date: d, amount: installment, paid: applied, remaining, state };
  });

  // Arrears aging for this loan
  const overdueDays = daysOverdue(loan.due_date);
  const inArrears = loan.source === "loan" && outstanding > 0 && overdueDays > 0;
  const bucket = arrearsBucket(overdueDays);

  const handleApprove = () => {
    if (!loan) return;
    approveApplication({ id: loan.id, client_id: loan.client_id, principal: loan.principal, limit_override_by: loan.limit_override_by });
  };

  const handleReject = async () => {
    if (!loan) return;
    setActing(true);
    const { error } = await supabase
      .from("loan_applications")
      .update({ status: "rejected", rejection_reason: rejectReason || "No reason provided" })
      .eq("id", loan.id);
    setActing(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Application rejected");
    setRejectOpen(false);
    setRejectReason("");
    queryClient.invalidateQueries({ queryKey: ["loan-detail", id] });
    queryClient.invalidateQueries({ queryKey: ["loan-applications"] });
  };


  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-4">
          <Link to="/loans">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-semibold">Loan {loan.client_code}</h1>
              {loan.loan_type && (
                <span className="text-sm px-2 py-0.5 rounded bg-secondary text-secondary-foreground">
                  {loan.loan_type}
                </span>
              )}
              <LoanStatusBadge status={loan.status as any} />
              {loan.restructured && (
                <span className="text-xs px-2 py-0.5 rounded bg-purple-500/10 text-purple-600">Restructured</span>
              )}
              {inArrears && (
                <span className={cn("text-xs px-2 py-0.5 rounded border", arrearsBucketClass(bucket))}>
                  {ARREARS_LABELS[bucket]} • {overdueDays}d late
                </span>
              )}
            </div>
            <p className="text-muted-foreground mt-1">
              {loan.disbursed_at
                ? `Disbursed on ${new Date(loan.disbursed_at).toLocaleDateString()}`
                : `Created on ${new Date(loan.created_at).toLocaleDateString()}`}
            </p>
          </div>
        </div>
        <AdminLoanActions
          loanId={loan.id}
          source={loan.source}
          status={loan.status}
          clientCode={loan.client_code}
          disbursedAt={loan.disbursed_at}
          onDeleted={() => navigate("/loans")}
        />
      </div>

      {loan.status === "reversed" && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          This loan has been reversed. All ledger entries were offset and any
          repayments refunded to the client. Original records are preserved for audit.
        </div>
      )}



      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <DollarSign className="w-5 h-5" />
                Loan Summary
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Principal</p>
                  <p className="text-xl font-semibold">
                    KES {loan.principal.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Interest</p>
                  <p className="text-xl font-semibold">
                    KES {loan.interest_amount.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Processing fee</p>
                  <p className="text-xl font-semibold">
                    KES {loan.processing_fee.toLocaleString()}
                  </p>
                  {loan.source === "loan" && <LoanFeesStatus loanId={loan.id} />}
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Total Due</p>
                  <p className="text-xl font-semibold">
                    KES {loan.total_due.toLocaleString()}
                  </p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-sm mb-2">
                  <span className="text-muted-foreground">Repayment Progress</span>
                  <span className="font-medium">{Math.round(progress)}%</span>
                </div>
                <Progress value={progress} className="h-3" />
                <div className="flex justify-between mt-2 text-sm">
                  <span className="text-success">
                    Paid: KES {paid.toLocaleString()}
                  </span>
                  <span className="text-muted-foreground">
                    Outstanding: KES {outstanding.toLocaleString()}
                  </span>
                </div>
              </div>

              {loan.source === "loan" && (
                <div className="grid grid-cols-3 gap-4 pt-2 border-t border-border">
                  <div>
                    <p className="text-xs text-muted-foreground">Outstanding Principal</p>
                    <p className="font-semibold">
                      KES {loan.outstanding_principal.toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Outstanding Interest</p>
                    <p className="font-semibold">
                      KES {loan.outstanding_interest.toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Outstanding Penalty</p>
                    <p className="font-semibold text-destructive">
                      KES {loan.outstanding_penalty.toLocaleString()}
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {loan.source === "loan" && (
            <PenaltyAdjustments
              loanId={loan.id}
              canModify={canModify}
              isOpen={["active", "overdue"].includes(loan.status)}
              penalty={loan.outstanding_penalty}
            />
          )}

          {restructureData && (
            <RestructurePanel
              restructures={restructureData.restructures}
              schedule={restructureData.schedule}
              isAdmin={currentUser?.role === "admin"}
              currentUserId={currentUser?.id ?? null}
              onChanged={refreshRestructures}
            />
          )}

          {!restructureData?.schedule.length && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="w-5 h-5" />
                Repayment Schedule
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground mb-3">
                {weeks} weekly installments of KES {Math.round(installment).toLocaleString()}
                {loan.disbursed_at ? " from disbursement" : " (projected from today — not yet disbursed)"}
              </p>
              <div className="rounded-md border border-border overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">#</th>
                      <th className="text-left px-3 py-2 font-medium">Due Date</th>
                      <th className="text-right px-3 py-2 font-medium">Installment</th>
                      <th className="text-right px-3 py-2 font-medium">Paid</th>
                      <th className="text-right px-3 py-2 font-medium">Remaining</th>
                      <th className="text-right px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.map((row) => (
                      <tr key={row.week} className="border-t border-border">
                        <td className="px-3 py-2">Week {row.week}</td>
                        <td className="px-3 py-2">{row.date.toLocaleDateString()}</td>
                        <td className="px-3 py-2 text-right font-medium">
                          KES {Math.round(row.amount).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right text-success">
                          KES {Math.round(row.paid).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right">
                          KES {Math.round(row.remaining).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span
                            className={cn(
                              "text-xs px-2 py-0.5 rounded border",
                              row.state === "paid" && "bg-success/10 text-success border-success/30",
                              row.state === "partial" && "bg-warning/10 text-warning border-warning/30",
                              row.state === "missed" && "bg-destructive/10 text-destructive border-destructive/30",
                              row.state === "due" && "bg-muted text-muted-foreground border-border",
                            )}
                          >
                            {row.state === "paid"
                              ? "Paid"
                              : row.state === "partial"
                                ? "Part paid"
                                : row.state === "missed"
                                  ? "Missed"
                                  : "Upcoming"}
                          </span>
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t border-border bg-muted/30 font-semibold">
                      <td className="px-3 py-2" colSpan={2}>Total</td>
                      <td className="px-3 py-2 text-right">KES {loan.total_due.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right text-success">KES {Math.round(paid).toLocaleString()}</td>
                      <td className="px-3 py-2 text-right">KES {Math.round(outstanding).toLocaleString()}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
          )}

          {loan.source === "loan" && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="flex items-center gap-2">
                  <History className="w-5 h-5" />
                  Repayment History
                </CardTitle>
                {canModify && (
                  <Button size="sm" variant="outline" onClick={() => setManualOpen(true)}>
                    <Plus className="w-4 h-4 mr-1" />
                    Add Repayment
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                {repayments.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">
                    No repayments recorded yet.
                  </p>
                ) : (
                  <div className="rounded-md border border-border overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="text-left px-3 py-2 font-medium">Date</th>
                          <th className="text-right px-3 py-2 font-medium">Amount</th>
                          <th className="text-left px-3 py-2 font-medium">M-Pesa Code</th>
                          <th className="text-left px-3 py-2 font-medium">Posted By</th>
                          <th className="text-left px-3 py-2 font-medium">Reference</th>
                          {currentUser?.role === "admin" && <th className="px-3 py-2" />}
                        </tr>
                      </thead>
                      <tbody>
                        {repayments.map((r: any) => {
                          const codeMatch = (r.description || "").match(/\b[A-Z0-9]{8,12}\b/);
                          const isManual = (r.description || "").toLowerCase().startsWith("manual");
                          return (
                            <tr key={r.id} className={`border-t border-border ${r.reversed ? "opacity-50" : ""}`}>
                              <td className="px-3 py-2">{new Date(r.transaction_date).toLocaleDateString()}</td>
                              <td className="px-3 py-2 text-right font-medium">
                                KES {Number(r.credit).toLocaleString()}
                              </td>
                              <td className="px-3 py-2 font-mono text-xs">{codeMatch?.[0] || "—"}</td>
                              <td className="px-3 py-2">{r.posted_by_name}</td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {isManual && <Badge variant="secondary" className="text-[10px]">Manual</Badge>}
                                  {r.reversed && <Badge variant="destructive" className="text-[10px]">Reversed</Badge>}
                                  <span className="text-xs text-muted-foreground truncate max-w-[180px]">
                                    {r.description}
                                  </span>
                                </div>
                              </td>
                              {currentUser?.role === "admin" && (
                                <td className="px-3 py-2 text-right">
                                  {!r.reversed && r.match_status === "posted" && (
                                    <ReversePaymentButton transactionId={r.id} amount={Number(r.credit)} description={r.description} />
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                        <tr className="border-t border-border bg-muted/30 font-semibold">
                          <td className="px-3 py-2">Total repaid</td>
                          <td className="px-3 py-2 text-right">
                            KES {repayments
                              .filter((r: any) => !r.reversed)
                              .reduce((s: number, r: any) => s + Number(r.credit || 0), 0)
                              .toLocaleString()}
                          </td>
                          <td colSpan={currentUser?.role === "admin" ? 4 : 3} />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>



        <div className="space-y-6">
          {client && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <User className="w-5 h-5" />
                  Client Information
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="font-medium text-lg">{client.name}</p>
                  <p className="text-sm text-muted-foreground">{client.client_code}</p>
                </div>
                <div className="space-y-2">
                  {client.phone && (
                    <div className="flex items-center gap-2 text-sm">
                      <Phone className="w-4 h-4 text-muted-foreground" />
                      <span>{client.phone}</span>
                    </div>
                  )}
                  {client.location && (
                    <div className="flex items-center gap-2 text-sm">
                      <MapPin className="w-4 h-4 text-muted-foreground" />
                      <span>{client.location}</span>
                    </div>
                  )}
                </div>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => navigate(`/clients/${client.client_code}`)}
                >
                  View Client Profile
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="w-5 h-5" />
                Key Dates
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Created</span>
                <span className="text-sm font-medium">
                  {new Date(loan.created_at).toLocaleDateString()}
                </span>
              </div>
              {loan.disbursed_at && (
                <div className="flex justify-between">
                  <span className="text-sm text-muted-foreground">Disbursement</span>
                  <span className="text-sm font-medium">
                    {new Date(loan.disbursed_at).toLocaleDateString()}
                  </span>
                </div>
              )}
              {loan.due_date && (
                <div className="flex justify-between">
                  <span className="text-sm text-muted-foreground">Due Date</span>
                  <span className="text-sm font-medium">
                    {new Date(loan.due_date).toLocaleDateString()}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="w-5 h-5" />
                Actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {/* Fees status before payout, for whoever approves and disburses */}
              {loan.source === "application" && ["applied", "pending", "approved"].includes(loan.status) && canModify && (
                <div className="pb-2"><FeeStatusCard clientId={loan.client_id} title="Fees before payout" /></div>
              )}
              {/* Application lifecycle actions */}
              {loan.source === "application" && loan.status === "applied" && (
                canModify ? (
                  <>
                    <Button className="w-full" onClick={handleApprove} disabled={acting || approving}>
                      <CheckCircle className="w-4 h-4 mr-2" />
                      Approve Application
                    </Button>
                    <Button className="w-full" variant="destructive" onClick={() => setRejectOpen(true)} disabled={acting}>
                      <XCircle className="w-4 h-4 mr-2" />
                      Reject Application
                    </Button>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">Awaiting back-office approval.</p>
                )
              )}
              {loan.source === "application" && loan.status === "approved" && (
                currentUser?.role === "admin" ? (
                  <Button className="w-full" onClick={() => setDisburseOpen(true)} disabled={acting}>
                    <Banknote className="w-4 h-4 mr-2" />
                    Disburse Loan
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">Approved — waiting for an admin to disburse.</p>
                )
              )}
              {loan.source === "application" && loan.status === "rejected" && (
                <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
                  <p className="font-medium text-destructive">Application rejected</p>
                  {loan.rejection_reason && (
                    <p className="text-xs text-muted-foreground mt-1">{loan.rejection_reason}</p>
                  )}
                </div>
              )}

              {/* Live loan: payments */}
              {loan.source === "loan" && (
                payOpen ? (
                  <div className="space-y-2">
                    <input
                      type="number"
                      placeholder="Amount (KES)"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm"
                      autoFocus
                    />
                    <div className="flex gap-2">
                      <Button className="flex-1" onClick={handleRecordPayment}>
                        Continue
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setPayOpen(false);
                          setPayAmount("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button className="w-full" onClick={() => setPayOpen(true)}>
                    <DollarSign className="w-4 h-4 mr-2" />
                    Record Payment
                  </Button>
                )
              )}

              {loan.source === "loan" && canModify && ["active", "overdue"].includes(loan.status) && restructureData && !restructureData.pending && (
                <Button className="w-full" variant="outline" onClick={() => setRestructureOpen(true)}>
                  <Repeat className="w-4 h-4 mr-2" />
                  Restructure Loan
                </Button>
              )}

              <Button className="w-full" variant="outline" onClick={handleSendReminder}>
                <Send className="w-4 h-4 mr-2" />
                Send Reminder
              </Button>
              <Button className="w-full" variant="outline" onClick={handlePrint}>
                <Printer className="w-4 h-4 mr-2" />
                Print Statement
              </Button>
            </CardContent>

          </Card>
        </div>
      </div>

      {loan.source === "loan" && (
        <AddManualRepaymentDialog
          loan={{
            id: loan.id,
            client_id: loan.client_id,
            status: loan.status,
            outstanding_principal: loan.outstanding_principal,
            outstanding_interest: loan.outstanding_interest,
            outstanding_penalty: loan.outstanding_penalty,
          }}
          open={manualOpen}
          onOpenChange={setManualOpen}
          onPosted={() => {
            queryClient.invalidateQueries({ queryKey: ["loan-detail", id] });
            queryClient.invalidateQueries({ queryKey: ["repayment-history", loan.id] });
            queryClient.invalidateQueries({ queryKey: ["loans"] });
          }}
        />
      )}

      {approveDialog}

      {loan.source === "loan" && (
        <ProposeRestructureDialog
          open={restructureOpen}
          onOpenChange={setRestructureOpen}
          loan={{
            id: loan.id,
            outstanding_principal: loan.outstanding_principal,
            outstanding_interest: loan.outstanding_interest,
            outstanding_penalty: loan.outstanding_penalty,
            due_date: loan.due_date,
          }}
          onProposed={refreshRestructures}
        />
      )}

      {pendingTx && (
        <PostTransactionDialog
          transaction={pendingTx}
          open={!!pendingTx}
          onOpenChange={(o) => !o && setPendingTx(null)}
          onPosted={() => {
            setPendingTx(null);
            queryClient.invalidateQueries({ queryKey: ["loan-detail", id] });
            queryClient.invalidateQueries({ queryKey: ["loans"] });
          }}
        />
      )}

      {loan.source === "application" && (
        <DisburseLoanDialog
          application={{
            id: loan.id,
            client_id: loan.client_id,
            client_code: loan.client_code,
            loan_type: loan.loan_type,
            principal: loan.principal,
            interest_amount: loan.interest_amount,
            processing_fee: loan.processing_fee,
            total_due: loan.total_due,
            duration_weeks: loan.duration_weeks,
            documents: (loan as any).documents,
          }}
          open={disburseOpen}
          onOpenChange={setDisburseOpen}
          onDisbursed={(loanId) => {
            setDisburseOpen(false);
            queryClient.invalidateQueries({ queryKey: ["loans"] });
            queryClient.invalidateQueries({ queryKey: ["loan-applications"] });
            navigate(`/loans/${loanId}`);
          }}
        />
      )}

      <AlertDialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject this application?</AlertDialogTitle>
            <AlertDialogDescription>
              The applicant will be marked as rejected. Reason is shown on the application record.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">Reason</Label>
            <Textarea rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. insufficient KYC, repayment capacity concerns" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setRejectReason("")}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleReject}>Reject</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AdminLoanActions({
  loanId,
  source,
  status,
  clientCode,
  disbursedAt,
  onDeleted,
}: {
  loanId: string;
  source: "loan" | "application";
  status: string;
  clientCode: string | null;
  disbursedAt: string | null;
  onDeleted: () => void;
}) {
  const { user } = useCurrentUser();
  const role = user?.role;
  const canReverse =
    (role === "admin" || role === "back_office") &&
    source === "loan" &&
    !!disbursedAt &&
    status !== "reversed";
  const canDelete = role === "admin" && source === "application";

  if (!canReverse && !canDelete) return null;

  return (
    <div className="flex items-center gap-2">
      {canReverse && <ReverseLoanDialog loanId={loanId} clientCode={clientCode} />}
      {canDelete && <DeleteLoanButton applicationId={loanId} variant="full" onDeleted={onDeleted} />}
    </div>
  );
}
