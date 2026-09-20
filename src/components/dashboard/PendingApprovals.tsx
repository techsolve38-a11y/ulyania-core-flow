import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Inbox } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const kes = (n: number) => `KES ${Number(n || 0).toLocaleString("en-KE")}`;

export function PendingApprovals() {
  const { data, isError, refetch } = useQuery({
    queryKey: ["dashboard", "pending-approvals"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transactions")
        .select("id, transaction_date, credit, payment_provider, client_id, created_by")
        .eq("match_status", "pending_approval")
        .gt("credit", 0)
        .order("transaction_date", { ascending: false })
        .limit(5);
      if (error) throw error;
      const transactions = data || [];
      const clientIds = Array.from(new Set(transactions.map((tx) => tx.client_id).filter(Boolean))) as string[];
      const officerIds = Array.from(new Set(transactions.map((tx) => tx.created_by).filter(Boolean))) as string[];

      const clientsById = new Map<string, { id: string; name: string; client_code: string }>();
      if (clientIds.length > 0) {
        const { data: clients, error: clientsError } = await supabase
          .from("clients")
          .select("id, name, client_code")
          .in("id", clientIds);
        if (clientsError) throw clientsError;
        (clients || []).forEach((client) => clientsById.set(client.id, client));
      }

      const officersById = new Map<string, string>();
      if (officerIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("user_id, full_name")
          .in("user_id", officerIds);
        (profiles || []).forEach((p) => { if (p.full_name) officersById.set(p.user_id, p.full_name); });
      }

      return transactions.map((tx) => ({
        ...tx,
        clients: tx.client_id ? clientsById.get(tx.client_id) ?? null : null,
        officerName: tx.created_by ? officersById.get(tx.created_by) ?? null : null,
      }));
    },
  });


  useEffect(() => {
    const channel = supabase
      .channel("pending-approvals-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => refetch())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [refetch]);

  return (
    <div className="metric-card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-medium text-muted-foreground">Payments awaiting approval</h3>
        {data && data.length > 0 && <Badge variant="secondary">{data.length}</Badge>}
      </div>

      {isError ? (
        <Card className="p-3 text-center">
          <p className="text-sm text-destructive">Could not load waiting payments.</p>
        </Card>
      ) : !data || data.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">Nothing waiting right now.</p>
      ) : (
        <div className="space-y-3">
          {data.map((tx) => (
            <div key={tx.id} className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">
                  {tx.clients?.name || "Unknown client"}
                </p>
                <p className="text-xs text-muted-foreground truncate">
                  {format(new Date(tx.transaction_date), "dd MMM, HH:mm")} ·{" "}
                  {tx.payment_provider === "tuma" ? "M-Pesa request" : "Cash collection"}
                </p>
                <p className="text-xs text-muted-foreground truncate">
                  Submitted by <span className="font-medium text-foreground">{tx.officerName || "staff"}</span>
                </p>

              </div>
              <span className="text-sm font-semibold shrink-0">{kes(Number(tx.credit || 0))}</span>
            </div>
          ))}
        </div>
      )}

      <Button asChild variant="outline" size="sm" className="w-full mt-4">
        <Link to="/reconciliation">
          <Inbox className="w-4 h-4 mr-2" />
          Review &amp; approve
        </Link>
      </Button>
    </div>
  );
}
