import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, AlertCircle, CheckCircle2, Inbox } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PostTransactionDialog } from "@/components/suspense/PostTransactionDialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { format } from "date-fns";
import { toast } from "sonner";
import { PastePaymentDialog } from "@/components/payments/PastePaymentDialog";
import { useCurrentUser } from "@/hooks/useCurrentUser";

interface SuspenseTx {
  id: string;
  transaction_date: string;
  description: string | null;
  credit: number | null;
  match_status: string;
  match_confidence: number | null;
  match_reason: string | null;
  client_id: string | null;
  loan_id: string | null;
  created_by: string | null;
  allocation: { penalty: number; interest: number; principal: number; unallocated: number } | null;
  clients?: { name: string; client_code: string } | null;
  submitter?: { full_name: string | null } | null;
}

type TabKey = "auto_matched" | "suspense" | "pending_approval";

export default function Suspense() {
  const [selected, setSelected] = useState<SuspenseTx | null>(null);
  const [rejectTarget, setRejectTarget] = useState<SuspenseTx | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [tab, setTab] = useState<TabKey>("pending_approval");
  const { user: currentUser } = useCurrentUser();
  const canPostPayments = currentUser?.role === "admin" || currentUser?.role === "back_office";

  const { data: transactions, isLoading, isError, refetch } = useQuery({
    queryKey: ["suspense", tab],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transactions")
        .select("id, transaction_date, description, credit, match_status, match_confidence, match_reason, client_id, loan_id, created_by, allocation")
        .eq("match_status", tab)
        .order("transaction_date", { ascending: false })
        .limit(200);
      if (error) throw error;
      const rows = (data || []) as SuspenseTx[];
      const clientIds = [...new Set(rows.map((row) => row.client_id).filter(Boolean))] as string[];
      const creatorIds = [...new Set(rows.map((row) => row.created_by).filter(Boolean))] as string[];
      const [clientsRes, profilesRes] = await Promise.all([
        clientIds.length ? supabase.from("clients").select("id, name, client_code").in("id", clientIds) : Promise.resolve({ data: [], error: null }),
        creatorIds.length ? supabase.from("profiles").select("user_id, full_name").in("user_id", creatorIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (clientsRes.error) throw clientsRes.error;
      if (profilesRes.error) throw profilesRes.error;
      const clients = new Map((clientsRes.data || []).map((client: any) => [client.id, client]));
      const profiles = new Map((profilesRes.data || []).map((profile: any) => [profile.user_id, profile]));
      return rows.map((row) => ({
        ...row,
        clients: row.client_id ? clients.get(row.client_id) || null : null,
        submitter: row.created_by ? profiles.get(row.created_by) || null : null,
      }));
    },
  });

  const handleReject = async () => {
    if (!rejectTarget) return;
    if (rejectReason.trim().length < 3) { toast.error("Enter a rejection reason"); return; }
    const { data, error } = await supabase.functions.invoke("tuma-approve-payment", {
      body: { action: "reject", transaction_id: rejectTarget.id, rejection_reason: rejectReason.trim() },
    });
    if (error || (data as any)?.error) { toast.error((data as any)?.error || "Could not reject transaction"); return; }
    toast.success("Submission rejected");
    setRejectTarget(null);
    setRejectReason("");
    refetch();
  };

  return (
    <div className="space-y-6">
      <div className="page-header flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="page-title">Transaction Review</h1>
          <p className="page-subtitle">
            Approve field collections, confirm auto-matches, and resolve unmatched transactions
          </p>
        </div>
        {canPostPayments && <PastePaymentDialog onPosted={() => refetch()} />}
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
        <TabsList>
          <TabsTrigger value="pending_approval">
            <Inbox className="w-4 h-4 mr-2" /> Pending field collections
          </TabsTrigger>
          <TabsTrigger value="auto_matched">
            <CheckCircle2 className="w-4 h-4 mr-2" /> Auto-matched
          </TabsTrigger>
          <TabsTrigger value="suspense">
            <AlertCircle className="w-4 h-4 mr-2" /> Suspense
          </TabsTrigger>
        </TabsList>

        <TabsContent value={tab} className="mt-4">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : isError ? (
            <Card className="p-8 text-center text-destructive">Could not load transactions. Please try again.</Card>
          ) : !transactions || transactions.length === 0 ? (
            <Card className="p-8 text-center text-muted-foreground">
              No {tab === "auto_matched" ? "auto-matched" :
                  tab === "pending_approval" ? "pending field" : "unmatched"} transactions.
            </Card>
          ) : (
            <div className="space-y-3">
              {transactions.map((tx) => (
                <Card key={tx.id} className="p-4">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-lg font-semibold">
                          KES {Number(tx.credit || 0).toLocaleString()}
                        </span>
                        {tab === "pending_approval" ? (
                          <Badge variant="secondary">Awaiting approval</Badge>
                        ) : (
                          <Badge variant={tab === "auto_matched" ? "default" : "secondary"}>
                            {Math.round((tx.match_confidence || 0) * 100)}% confidence
                          </Badge>
                        )}
                      </div>
                      {tab === "pending_approval" && tx.clients && (
                        <p className="text-sm text-foreground">
                          {tx.clients.name} ({tx.clients.client_code})
                        </p>
                      )}
                      <p className="text-sm text-muted-foreground truncate">{tx.description}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {format(new Date(tx.transaction_date), "PPp")}
                        {tx.match_reason ? ` • ${tx.match_reason}` : ""}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {tab === "pending_approval" && (
                        <Button variant="outline" size="sm" onClick={() => setRejectTarget(tx)}>
                          Reject
                        </Button>
                      )}
                      <Button onClick={() => setSelected(tx)} size="sm">
                        {tab === "pending_approval" ? "Approve & Post" : "Review & Post"}
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {selected && (
        <PostTransactionDialog
          transaction={selected}
          open={!!selected}
          onOpenChange={(o) => !o && setSelected(null)}
          onPosted={() => {
            setSelected(null);
            refetch();
          }}
        />
      )}

      <AlertDialog open={!!rejectTarget} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject this submission?</AlertDialogTitle>
            <AlertDialogDescription>
              The field officer will see the rejection and the reason. Loan balances are not touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">Reason</Label>
            <Textarea rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. amount doesn't match deposit slip" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setRejectReason(""); }}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleReject}>Reject</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
