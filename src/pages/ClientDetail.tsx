import { useClientCredit } from "@/hooks/useClientCredit";
import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, User, Phone, MapPin, CreditCard, Calendar, Mail, FileText, Edit, TrendingUp, Loader2, Printer, Send, HandCoins, UserCheck, Ban, Receipt } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RecordCashCollectionDialog } from "@/components/collections/RecordCashCollectionDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ClientStatusBadge } from "@/components/clients/ClientStatusBadge";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useFieldOfficers } from "@/hooks/useFieldOfficers";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { LoanLimitCard } from "@/components/loans/LoanLimitCard";

interface ClientLoanRow {
  id: string;
  detail_id: string;
  kind: "loan" | "application";
  principal: number;
  status: string;
  created_at: string;
  loan_type: string;
  disbursed_at: string | null;
  due_date: string | null;
  total_due: number;
  outstanding: number;
  paid: number;
  restructured: boolean;
}

const fmtKes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString() : "—");
const daysLate = (due: string | null) => {
  if (!due) return 0;
  const days = Math.floor((Date.now() - new Date(due).getTime()) / 86_400_000);
  return days > 0 ? days : 0;
};

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const canAssign = user?.role === "admin" || user?.role === "back_office";
  const officers = useFieldOfficers(canAssign);
  const [reassigning, setReassigning] = useState(false);

  const { data: client, isLoading, refetch: refetchClient } = useQuery({
    queryKey: ["client", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("*")
        .eq("client_code", id!)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });

  const { data: loans } = useQuery({
    queryKey: ["client-loans", client?.id],
    queryFn: async () => {
      const [loanRes, appRes] = await Promise.all([
        supabase.from("loans")
          .select("id, client_code, principal, status, created_at, loan_application_id, disbursed_at, due_date, total_due, outstanding_principal, outstanding_interest, outstanding_penalty, restructured")
          .eq("client_id", client!.id),
        supabase.from("loan_applications").select("id, client_code, principal, status, created_at, loan_type, disbursed_loan_id").eq("client_id", client!.id),
      ]);
      if (loanRes.error) throw loanRes.error;
      if (appRes.error) throw appRes.error;
      const appsByLoan = new Map((appRes.data || []).filter((app) => app.disbursed_loan_id).map((app) => [app.disbursed_loan_id, app]));
      const live: ClientLoanRow[] = (loanRes.data || []).map((loan) => {
        const outstanding = Number(loan.outstanding_principal || 0) + Number(loan.outstanding_interest || 0) + Number(loan.outstanding_penalty || 0);
        const totalDue = Number(loan.total_due || 0);
        return {
          id: loan.id,
          detail_id: loan.id,
          kind: "loan",
          principal: Number(loan.principal),
          status: loan.status,
          created_at: loan.created_at,
          loan_type: appsByLoan.get(loan.id)?.loan_type || "Loan",
          disbursed_at: loan.disbursed_at,
          due_date: loan.due_date,
          total_due: totalDue,
          outstanding: ["active", "overdue"].includes(loan.status) ? outstanding : 0,
          paid: Math.max(0, totalDue - outstanding),
          restructured: !!loan.restructured,
        };
      });
      const pending: ClientLoanRow[] = (appRes.data || []).filter((app) => !app.disbursed_loan_id).map((app) => ({
        id: app.id,
        detail_id: app.id,
        kind: "application",
        principal: Number(app.principal),
        status: app.status,
        created_at: app.created_at,
        loan_type: app.loan_type || "Loan",
        disbursed_at: null,
        due_date: null,
        total_due: 0,
        outstanding: 0,
        paid: 0,
        restructured: false,
      }));
      return [...live, ...pending].sort((a, b) =>
        new Date(b.disbursed_at || b.created_at).getTime() - new Date(a.disbursed_at || a.created_at).getTime());
    },
    enabled: !!client?.id,
  });

  const { data: payments } = useQuery({
    queryKey: ["client-payments", client?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transactions")
        .select("id, transaction_date, credit, description, loan_id, provider_transaction_id, match_status")
        .eq("client_id", client!.id)
        .gt("credit", 0)
        .eq("match_status", "posted")
        .order("transaction_date", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!client?.id,
  });

  const [blockOpen, setBlockOpen] = useState(false);
  const [blockReason, setBlockReason] = useState("");
  const [blocking, setBlocking] = useState(false);
  const setBlocked = async (blocked: boolean) => {
    if (!client) return;
    setBlocking(true);
    const { error } = await supabase.rpc("set_client_blocked", {
      _client_id: client.id, _blocked: blocked, ...(blocked ? { _reason: blockReason.trim() } : {}),
    });
    setBlocking(false);
    if (error) { toast.error(error.message); return; }
    toast.success(blocked ? "Client blocked. They can't get new loans until unblocked." : "Client unblocked");
    setBlockOpen(false);
    setBlockReason("");
    refetchClient();
  };

  const { credit: heldCredit, feePrepaid } = useClientCredit(client?.id);


  const reassign = async (officerId: string) => {
    if (!client) return;
    setReassigning(true);
    try {
      const newId = officerId === "__none__" ? null : officerId;
      const { error } = await supabase.from("clients").update({ assigned_officer_id: newId }).eq("id", client.id);
      if (error) throw error;
      toast.success(newId ? "Officer assigned" : "Officer unassigned");
      await refetchClient();
    } catch (e: any) {
      toast.error(e.message || "Failed to update officer");
    } finally {
      setReassigning(false);
    }
  };


  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!client) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Link to="/clients">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <h1 className="text-2xl font-semibold">Client Not Found</h1>
        </div>
        <Card>
          <CardContent className="py-12 text-center">
            <User className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground">
              The client you're looking for doesn't exist or has been removed.
            </p>
            <Link to="/clients">
              <Button className="mt-4">Back to Clients</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const activeLoans = loans?.filter((l) => l.status === "active" || l.status === "overdue").length || 0;
  const completedLoans = loans?.filter((l) => l.status === "closed").length || 0;
  const totalBorrowed = loans?.filter((l) => l.kind === "loan" && l.status !== "reversed").reduce((sum, l) => sum + l.principal, 0) || 0;
  const totalOwed = loans?.reduce((sum, l) => sum + l.outstanding, 0) || 0;
  const overdueCount = loans?.filter((l) => l.status === "overdue").length || 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-4">
          <Link to="/clients">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold">{client.name}</h1>
              <ClientStatusBadge status={client.status as any} />
            </div>
            <p className="text-muted-foreground mt-1">{client.client_code}</p>
            {client.status === "blocked" ? (
              <p className="text-sm text-destructive mt-1">
                Blocked{client.blocked_reason ? `: ${client.blocked_reason}` : ""}. No new loans until unblocked.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground mt-1">Status updates automatically from this client's loans.</p>
            )}
            {(heldCredit > 0 || feePrepaid > 0) && (
              <p className="text-sm mt-1">
                {heldCredit > 0 && <>Credit held: <span className="font-medium">KES {heldCredit.toLocaleString()}</span></>}
                {heldCredit > 0 && feePrepaid > 0 && " · "}
                {feePrepaid > 0 && <>Next loan fee prepaid: KES {feePrepaid.toLocaleString()}</>}
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2 flex-wrap justify-end">
          {canAssign && (
            client.status === "blocked" ? (
              <Button variant="outline" className="gap-2" onClick={() => setBlocked(false)} disabled={blocking}>
                <Ban className="w-4 h-4" />
                Unblock
              </Button>
            ) : (
              <Button variant="outline" className="gap-2 text-destructive" onClick={() => setBlockOpen(true)}>
                <Ban className="w-4 h-4" />
                Block
              </Button>
            )
          )}
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => toast.info("Client editing is coming soon — use Settings for now")}
          >
            <Edit className="w-4 h-4" />
            Edit Client
          </Button>
        </div>
      </div>


      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Stats Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Owes now</p>
                <p className={`text-xl font-semibold ${overdueCount > 0 ? "text-destructive" : ""}`}>{fmtKes(totalOwed)}</p>
                {overdueCount > 0 && <p className="text-xs text-destructive mt-1">{overdueCount} overdue</p>}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Active</p>
                <p className="text-2xl font-semibold text-success">{activeLoans}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Repaid</p>
                <p className="text-2xl font-semibold">{completedLoans}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total Borrowed</p>
                <p className="text-xl font-semibold">KES {totalBorrowed.toLocaleString()}</p>
              </CardContent>
            </Card>
          </div>

          {/* Loan History */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="w-5 h-5" />
                Loan History
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loans && loans.length > 0 ? (
                <div className="space-y-3">
                  {loans.map((loan) => {
                    const late = loan.status === "overdue" ? daysLate(loan.due_date) : 0;
                    const pct = loan.total_due > 0 ? Math.min(100, (loan.paid / loan.total_due) * 100) : 0;
                    return (
                      <Link
                        key={loan.id}
                        to={`/loans/${loan.detail_id}`}
                        className={`block p-4 rounded-lg bg-muted/50 hover:bg-muted transition-colors ${loan.status === "overdue" ? "border border-destructive/30" : ""}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-medium">{fmtKes(loan.principal)}</p>
                              <span className="text-xs px-2 py-0.5 rounded bg-secondary text-secondary-foreground">{loan.loan_type}</span>
                              {loan.restructured && (
                                <span className="text-xs px-2 py-0.5 rounded bg-purple-500/10 text-purple-600">Restructured</span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground mt-1">
                              {loan.kind === "application"
                                ? `Applied ${fmtDate(loan.created_at)}`
                                : `Disbursed ${fmtDate(loan.disbursed_at)} · Due ${fmtDate(loan.due_date)}`}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <LoanStatusBadge status={loan.status as any} />
                            {loan.outstanding > 0 && (
                              <span className={`text-sm font-semibold ${loan.status === "overdue" ? "text-destructive" : ""}`}>
                                Owes {fmtKes(loan.outstanding)}
                              </span>
                            )}
                            {late > 0 && <span className="text-xs text-destructive">{late} days late</span>}
                          </div>
                        </div>
                        {loan.kind === "loan" && loan.status !== "reversed" && loan.total_due > 0 && (
                          <div className="mt-3">
                            <div className="h-1.5 rounded-full bg-border overflow-hidden">
                              <div className="h-full bg-success" style={{ width: `${pct}%` }} />
                            </div>
                            <p className="text-xs text-muted-foreground mt-1">
                              Paid {fmtKes(loan.paid)} of {fmtKes(loan.total_due)}
                            </p>
                          </div>
                        )}
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 text-center text-muted-foreground">
                  <CreditCard className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p>No loans yet</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent payments */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Receipt className="w-5 h-5" />
                Recent Payments
              </CardTitle>
            </CardHeader>
            <CardContent>
              {payments && payments.length > 0 ? (
                <div className="divide-y divide-border">
                  {payments.map((p) => {
                    const loan = loans?.find((l) => l.id === p.loan_id);
                    const row = (
                      <div className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm">{new Date(p.transaction_date).toLocaleDateString()}</p>
                          <p className="text-xs text-muted-foreground truncate">
                            {p.provider_transaction_id ? `${p.provider_transaction_id} · ` : ""}
                            {loan ? `${fmtKes(loan.principal)} loan` : "Not linked to a loan"}
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-success shrink-0">{fmtKes(Number(p.credit))}</span>
                      </div>
                    );
                    return loan ? (
                      <Link key={p.id} to={`/loans/${loan.detail_id}`} className="block hover:bg-muted/50 -mx-2 px-2 rounded">{row}</Link>
                    ) : (
                      <div key={p.id}>{row}</div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-4 text-center text-sm text-muted-foreground">No payments recorded yet</p>
              )}
            </CardContent>
          </Card>

          {/* Notes */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="w-5 h-5" />
                Notes
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">
                {client.notes || "No notes available for this client."}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <User className="w-5 h-5" />
                Contact Information
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3">
                <Phone className="w-4 h-4 text-muted-foreground" />
                <span>{client.phone}</span>
              </div>
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-muted-foreground" />
                <span>{client.email || "Not provided"}</span>
              </div>
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-muted-foreground" />
                <span>{client.location || "Not specified"}</span>
              </div>
              <div className="flex items-center gap-3">
                <FileText className="w-4 h-4 text-muted-foreground" />
                <span>ID: {client.id_number || "Not provided"}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calendar className="w-5 h-5" />
                Membership
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Member Since</span>
                <span className="text-sm font-medium">
                  {new Date(client.created_at).toLocaleDateString()}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserCheck className="w-5 h-5" />
                Assigned Officer
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm">
                {officers.find((o) => o.id === (client as any).assigned_officer_id)?.name ||
                  (canAssign ? "Unassigned" : "Not assigned")}
              </p>
              {canAssign && (
                <Select
                  value={(client as any).assigned_officer_id || "__none__"}
                  onValueChange={reassign}
                  disabled={reassigning}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Assign officer" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Unassigned</SelectItem>
                    {officers.map((o) => (
                      <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </CardContent>
          </Card>

          <LoanLimitCard clientId={client.id} isAdmin={user?.role === "admin"} />

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5" />
                Quick Actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <RecordCashCollectionDialog
                clientId={client.id}
                trigger={
                  <Button className="w-full" variant="default">
                    <HandCoins className="w-4 h-4 mr-2" />
                    Record Cash Collection
                  </Button>
                }
              />
              <Button
                className="w-full"
                variant="outline"
                onClick={() => navigate(`/applications?clientId=${client.id}`)}
              >
                <CreditCard className="w-4 h-4 mr-2" />
                Create New Loan
              </Button>
              <Button
                className="w-full"
                variant="outline"
                onClick={() =>
                  client.phone
                    ? toast.info(`SMS to ${client.phone} queued (sender not yet configured)`)
                    : toast.error("No phone number on file")
                }
              >
                <Send className="w-4 h-4 mr-2" />
                Send SMS
              </Button>
              <Button className="w-full" variant="outline" onClick={() => window.print()}>
                <Printer className="w-4 h-4 mr-2" />
                Print Statement
              </Button>
            </CardContent>

          </Card>
        </div>
      </div>
      <Dialog open={blockOpen} onOpenChange={setBlockOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Block {client.name}?</DialogTitle>
            <DialogDescription>
              Blocked clients can't get new loan applications. Existing loans and payments carry on as normal.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="block-reason">Reason</Label>
            <Textarea id="block-reason" value={blockReason} onChange={(e) => setBlockReason(e.target.value)} className="min-h-[70px]" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBlockOpen(false)} disabled={blocking}>Cancel</Button>
            <Button variant="destructive" onClick={() => setBlocked(true)} disabled={blocking || blockReason.trim().length < 5}>
              {blocking && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Block client
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
