import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, CheckCircle, XCircle, Eye, Clock, AlertTriangle, FileText } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useApproveApplication } from "@/components/loans/useApproveApplication";
import { FeeBadge, FeeStatusCard, type FeesDue } from "@/components/loans/FeeStatus";

export default function ApplicationsList() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("all");
  const [selectedApp, setSelectedApp] = useState<any>(null);
  const queryClient = useQueryClient();
  const { user: currentUser } = useCurrentUser();
  const { approve, approving, dialog: approveDialog } = useApproveApplication(currentUser?.role === "admin", () => {
    queryClient.invalidateQueries({ queryKey: ["loan-applications"] });
    queryClient.invalidateQueries({ queryKey: ["loans"] });
    setSelectedApp(null);
  });

  const { data: applications, isLoading } = useQuery({
    queryKey: ["loan-applications"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("loan_applications")
        .select("*, clients(name, phone)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  // Fee status for applications still waiting (one check per client).
  const canSeeFees = currentUser?.role === "admin" || currentUser?.role === "back_office";
  const waitingClients = [...new Set((applications ?? [])
    .filter((a) => ["applied", "pending", "approved"].includes(a.status) && a.client_id)
    .map((a) => a.client_id as string))];
  const { data: feesByClient } = useQuery({
    queryKey: ["fees-due-by-client", waitingClients.sort().join(",")],
    enabled: canSeeFees && waitingClients.length > 0,
    queryFn: async () => {
      const entries = await Promise.all(waitingClients.map(async (id) => {
        const { data } = await supabase.rpc("client_fees_due_before_payout", { _client_id: id });
        return [id, data as unknown as FeesDue] as const;
      }));
      return Object.fromEntries(entries) as Record<string, FeesDue>;
    },
  });

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await supabase
        .from("loan_applications")
        .update({ status })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, { status }) => {
      queryClient.invalidateQueries({ queryKey: ["loan-applications"] });
      queryClient.invalidateQueries({ queryKey: ["loans"] });
      toast.success(`Application ${status} successfully`);
      setSelectedApp(null);
    },
    onError: (err: any) => toast.error(err.message),
  });

  const filtered = applications?.filter((app) => {
    const matchesSearch =
      app.client_code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (app.clients as any)?.name?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesTab =
      activeTab === "all" ||
      (activeTab === "pending" && app.status === "applied") ||
      app.status === activeTab;
    return matchesSearch && matchesTab;
  });

  const getStatusBadge = (status: string) => {
    const map: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
      applied: { label: "Pending Review", variant: "secondary" },
      approved: { label: "Approved", variant: "default" },
      rejected: { label: "Rejected", variant: "destructive" },
      active: { label: "Disbursed", variant: "outline" },
    };
    const s = map[status] || { label: status, variant: "secondary" as const };
    return <Badge variant={s.variant}>{s.label}</Badge>;
  };

  const getCount = (tab: string) =>
    applications?.filter((a) =>
      tab === "all" ? true : tab === "pending" ? a.status === "applied" : a.status === tab
    ).length || 0;

  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Loan Applications</h1>
        <p className="page-subtitle">Review, approve, or reject submitted loan applications</p>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="all">All ({getCount("all")})</TabsTrigger>
          <TabsTrigger value="pending">
            <Clock className="w-3.5 h-3.5 mr-1" />
            Pending ({getCount("pending")})
          </TabsTrigger>
          <TabsTrigger value="approved">Approved ({getCount("approved")})</TabsTrigger>
          <TabsTrigger value="rejected">Rejected ({getCount("rejected")})</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Search by client name or code..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10"
        />
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading applications...</div>
      ) : filtered && filtered.length > 0 ? (
        <div className="space-y-3">
          {filtered.map((app) => (
            <Card key={app.id} className="hover:shadow-md transition-shadow">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">
                        {(app.clients as any)?.name || app.client_code}
                      </span>
                      {getStatusBadge(app.status)}
                      {["applied", "pending", "approved"].includes(app.status) && app.client_id && (
                        <FeeBadge fees={feesByClient?.[app.client_id]} />
                      )}
                      {(app.documents as any)?.source === "google_form" && (
                        <Badge variant="outline" className="text-[10px]">Google Form</Badge>
                      )}
                      {app.status === "applied" && ((app.documents as any)?.flags?.length ?? 0) > 0 && (
                        <Badge variant="outline" className="text-[10px] border-warning text-warning">
                          <AlertTriangle className="w-3 h-3 mr-1" />{(app.documents as any).flags.length} to check
                        </Badge>
                      )}
                    </div>
                    <div className="flex gap-4 text-sm text-muted-foreground">
                      <span>{app.client_code}</span>
                      <span>KES {app.principal.toLocaleString()}</span>
                      <span>{app.loan_type}</span>
                      <span>{new Date(app.created_at).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => setSelectedApp(app)}>
                      <Eye className="w-4 h-4 mr-1" /> Review
                    </Button>
                    {app.status === "applied" && (
                      <>
                        <Button
                          size="sm"
                          variant="default"
                          disabled={approving}
                          onClick={() => approve(app)}
                        >
                          <CheckCircle className="w-4 h-4 mr-1" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => updateStatus.mutate({ id: app.id, status: "rejected" })}
                        >
                          <XCircle className="w-4 h-4 mr-1" /> Reject
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="text-center py-12 text-muted-foreground">No applications found</div>
      )}

      {/* Review Dialog */}
      <Dialog open={!!selectedApp} onOpenChange={() => setSelectedApp(null)}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Application Review</DialogTitle>
            <DialogDescription>
              {selectedApp && `${(selectedApp.clients as any)?.name} — ${selectedApp.client_code}`}
            </DialogDescription>
          </DialogHeader>
          {selectedApp && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <span className="text-muted-foreground">Loan Type</span>
                  <p className="font-medium">{selectedApp.loan_type}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Principal</span>
                  <p className="font-medium">KES {selectedApp.principal.toLocaleString()}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Interest</span>
                  <p className="font-medium">
                    KES {selectedApp.interest_amount.toLocaleString()} ({(selectedApp.interest_rate * 100)}%)
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Total Due</span>
                  <p className="font-medium">KES {selectedApp.total_due.toLocaleString()}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Duration</span>
                  <p className="font-medium">{selectedApp.duration_weeks} weeks</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Processing Fee</span>
                  <p className="font-medium">KES {selectedApp.processing_fee.toLocaleString()}</p>
                </div>
                <div className="col-span-2">
                  <span className="text-muted-foreground">Purpose</span>
                  <p className="font-medium">{selectedApp.purpose || "Not specified"}</p>
                </div>
                <div className="col-span-2">
                  <span className="text-muted-foreground">Status</span>
                  <div className="mt-1">{getStatusBadge(selectedApp.status)}</div>
                </div>
              </div>
              {canSeeFees && ["applied", "pending", "approved"].includes(selectedApp.status) && (
                <FeeStatusCard clientId={selectedApp.client_id} title="Fees before payout" />
              )}
              <GoogleFormDetails documents={selectedApp.documents} />
            </div>
          )}
          {selectedApp?.status === "applied" && (
            <DialogFooter>
              <Button
                variant="destructive"
                onClick={() => updateStatus.mutate({ id: selectedApp.id, status: "rejected" })}
              >
                Reject
              </Button>
              <Button disabled={approving} onClick={() => approve(selectedApp)}>
                Approve
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
      {approveDialog}
    </div>
  );
}

function GoogleFormDetails({ documents }: { documents: any }) {
  if (documents?.source !== "google_form") return null;
  const flags: string[] = documents.flags ?? [];
  const answers: { question: string; answer: string }[] = documents.answers ?? [];
  const links: string[] = documents.file_links ?? [];
  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-muted-foreground">
        From the Google Form
        {documents.submitted_at && `, sent ${new Date(documents.submitted_at).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}`}
      </p>
      {flags.length > 0 && (
        <div className="rounded-md border border-warning/40 bg-warning/10 p-3 space-y-1">
          {flags.map((f) => (
            <p key={f} className="flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 text-warning mt-0.5" />{f}</p>
          ))}
        </div>
      )}
      {links.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {links.map((l, i) => (
            <a key={l} href={l} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline text-xs">
              <FileText className="w-3 h-3" /> Uploaded file {i + 1}
            </a>
          ))}
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-primary">All form answers ({answers.length})</summary>
        <dl className="mt-2 space-y-2">
          {answers.map((a, i) => (
            <div key={i}>
              <dt className="text-muted-foreground text-xs">{a.question}</dt>
              <dd className="break-words">{/drive\.google\.com/.test(a.answer) ? "See uploaded files above" : a.answer || "—"}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
