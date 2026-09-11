import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Inbox } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const kes = (n: number) => `KES ${Number(n || 0).toLocaleString("en-KE")}`;

export function PendingApprovals() {
  const { data, refetch } = useQuery({
    queryKey: ["dashboard", "pending-approvals"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transactions")
        .select("id, transaction_date, credit, payment_provider, clients:client_id(name, client_code)")
        .eq("match_status", "pending_approval")
        .gt("credit", 0)
        .order("transaction_date", { ascending: false })
        .limit(5);
      if (error) throw error;
      return (data || []) as any[];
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

      {!data || data.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">Nothing waiting right now.</p>
      ) : (
        <div className="space-y-3">
          {data.map((tx) => (
            <div key={tx.id} className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">
                  {tx.clients?.name || "Unknown client"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {format(new Date(tx.transaction_date), "dd MMM, HH:mm")} ·{" "}
                  {tx.payment_provider === "tuma" ? "M-Pesa request" : "Cash collection"}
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
