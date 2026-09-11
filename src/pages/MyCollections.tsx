import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { RecordCashCollectionDialog } from "@/components/collections/RecordCashCollectionDialog";
import { format } from "date-fns";

interface Row {
  id: string;
  transaction_date: string;
  credit: number | null;
  description: string | null;
  match_status: string;
  rejection_reason: string | null;
  client_id: string | null;
  clients?: { name: string; client_code: string } | null;
}

const statusVariant = (s: string): "default" | "secondary" | "destructive" | "outline" => {
  if (s === "posted") return "default";
  if (s === "rejected") return "destructive";
  if (s === "pending_approval") return "secondary";
  return "outline";
};

const statusLabel = (s: string) =>
  s === "pending_approval" ? "Pending approval" :
  s === "posted" ? "Approved & posted" :
  s === "rejected" ? "Rejected" : s;

export default function MyCollections() {
  const { user } = useCurrentUser();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["my-collections", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transactions")
        .select("id, transaction_date, credit, description, match_status, rejection_reason, client_id")
        .eq("created_by", user!.id)
        .order("transaction_date", { ascending: false })
        .limit(200);
      if (error) throw error;
      const rows = (data || []) as Row[];
      const clientIds = [...new Set(rows.map((row) => row.client_id).filter(Boolean))] as string[];
      if (!clientIds.length) return rows;
      const { data: clients, error: clientsError } = await supabase
        .from("clients").select("id, name, client_code").in("id", clientIds);
      if (clientsError) throw clientsError;
      const byId = new Map((clients || []).map((client) => [client.id, client]));
      return rows.map((row) => ({ ...row, clients: row.client_id ? byId.get(row.client_id) || null : null }));
    },
  });

  return (
    <div className="space-y-6">
      <div className="page-header flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="page-title">My Collections</h1>
          <p className="page-subtitle">Cash collections you've submitted and their approval status</p>
        </div>
        <RecordCashCollectionDialog onSubmitted={() => refetch()} />
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : isError ? (
        <Card className="p-8 text-center text-destructive">Could not load your collections. Please try again.</Card>
      ) : !data || data.length === 0 ? (
        <Card className="p-8 text-center text-muted-foreground">
          No collections submitted yet.
        </Card>
      ) : (
        <div className="space-y-3">
          {data.map((tx) => (
            <Card key={tx.id} className="p-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-lg font-semibold">
                      KES {Number(tx.credit || 0).toLocaleString()}
                    </span>
                    <Badge variant={statusVariant(tx.match_status)}>
                      {statusLabel(tx.match_status)}
                    </Badge>
                  </div>
                  <p className="text-sm text-foreground truncate">
                    {tx.clients?.name ? `${tx.clients.name} (${tx.clients.client_code})` : "Unknown client"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {format(new Date(tx.transaction_date), "PPp")}
                  </p>
                  {tx.description && (
                    <p className="text-xs text-muted-foreground mt-1 truncate">{tx.description}</p>
                  )}
                  {tx.match_status === "rejected" && tx.rejection_reason && (
                    <p className="text-xs text-destructive mt-1">Reason: {tx.rejection_reason}</p>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
