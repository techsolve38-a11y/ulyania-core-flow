import { useClientCredit } from "@/hooks/useClientCredit";
import { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, User, Phone, MapPin, CreditCard, Calendar, Mail, FileText, Edit, TrendingUp, Loader2, Printer, Send, HandCoins, UserCheck } from "lucide-react";
import { RecordCashCollectionDialog } from "@/components/collections/RecordCashCollectionDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ClientStatusBadge } from "@/components/clients/ClientStatusBadge";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { LoanLimitCard } from "@/components/loans/LoanLimitCard";

interface OfficerOption { id: string; name: string; role: string; }

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const canAssign = user?.role === "admin" || user?.role === "back_office";
  const [officers, setOfficers] = useState<OfficerOption[]>([]);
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
        supabase.from("loans").select("id, client_code, principal, status, created_at, loan_application_id").eq("client_id", client!.id),
        supabase.from("loan_applications").select("id, client_code, principal, status, created_at, loan_type, disbursed_loan_id").eq("client_id", client!.id),
      ]);
      if (loanRes.error) throw loanRes.error;
      if (appRes.error) throw appRes.error;
      const appsByLoan = new Map((appRes.data || []).filter((app) => app.disbursed_loan_id).map((app) => [app.disbursed_loan_id, app]));
      const live = (loanRes.data || []).map((loan) => ({ ...loan, loan_type: appsByLoan.get(loan.id)?.loan_type || "Loan", detail_id: loan.id }));
      const pending = (appRes.data || []).filter((app) => !app.disbursed_loan_id).map((app) => ({ ...app, detail_id: app.id }));
      return [...live, ...pending].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
    enabled: !!client?.id,
  });

  const { credit: heldCredit, feePrepaid } = useClientCredit(client?.id);

  useEffect(() => {
    if (!canAssign) return;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("manage-users", { body: { action: "list_field_officers" } });
        if (error) throw error;
        setOfficers((data?.users || []) as OfficerOption[]);
      } catch (e) { console.error(e); }
    })();
  }, [canAssign]);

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
  const totalBorrowed = loans?.filter((l) => ["active", "overdue", "closed", "reversed"].includes(l.status)).reduce((sum, l) => sum + Number(l.principal), 0) || 0;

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
            {(heldCredit > 0 || feePrepaid > 0) && (
              <p className="text-sm mt-1">
                {heldCredit > 0 && <>Credit held: <span className="font-medium">KES {heldCredit.toLocaleString()}</span></>}
                {heldCredit > 0 && feePrepaid > 0 && " · "}
                {feePrepaid > 0 && <>Next loan fee prepaid: KES {feePrepaid.toLocaleString()}</>}
              </p>
            )}
          </div>
        </div>
        <Button
          variant="outline"
          className="gap-2"
          onClick={() => toast.info("Client editing is coming soon — use Settings for now")}
        >
          <Edit className="w-4 h-4" />
          Edit Client
        </Button>
      </div>


      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Stats Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total Loans</p>
                <p className="text-2xl font-semibold">{loans?.length || 0}</p>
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
                <p className="text-sm text-muted-foreground">Completed</p>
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
                  {loans.map((loan) => (
                    <Link
                      key={loan.id}
                      to={`/loans/${loan.detail_id}`}
                      className="flex items-center justify-between p-4 rounded-lg bg-muted/50"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium">{loan.client_code}</p>
                          <span className="text-xs px-2 py-0.5 rounded bg-secondary text-secondary-foreground">
                            {loan.loan_type}
                          </span>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          Principal: KES {Number(loan.principal).toLocaleString()}
                        </p>
                      </div>
                      <LoanStatusBadge status={loan.status as any} />
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-muted-foreground">
                  <CreditCard className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p>No loans yet</p>
                </div>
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
    </div>
  );
}
