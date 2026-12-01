import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, CheckCircle, XCircle, Eye, Clock } from "lucide-react";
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
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">
                        {(app.clients as any)?.name || app.client_code}
                      </span>
                      {getStatusBadge(app.status)}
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
        <DialogContent>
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
