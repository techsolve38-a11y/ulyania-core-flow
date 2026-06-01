import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PostTransactionDialog } from "@/components/suspense/PostTransactionDialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { format } from "date-fns";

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
  allocation: { penalty: number; interest: number; principal: number; unallocated: number } | null;
}

export default function Suspense() {
  const [selected, setSelected] = useState<SuspenseTx | null>(null);
  const [tab, setTab] = useState<"suspense" | "auto_matched">("auto_matched");

  const { data: transactions, isLoading, refetch } = useQuery({
    queryKey: ["suspense", tab],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transactions")
        .select("*")
        .eq("match_status", tab)
        .order("transaction_date", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data || []) as unknown as SuspenseTx[];
    },
  });

  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Transaction Review</h1>
        <p className="page-subtitle">
          Confirm auto-matched repayments and resolve unmatched transactions
        </p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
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
          ) : !transactions || transactions.length === 0 ? (
            <Card className="p-8 text-center text-muted-foreground">
              No {tab === "auto_matched" ? "auto-matched" : "unmatched"} transactions.
            </Card>
          ) : (
            <div className="space-y-3">
              {transactions.map((tx) => (
                <Card key={tx.id} className="p-4">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-lg font-semibold">
                          KES {Number(tx.credit || 0).toLocaleString()}
                        </span>
                        <Badge variant={tab === "auto_matched" ? "default" : "secondary"}>
                          {Math.round((tx.match_confidence || 0) * 100)}% confidence
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground truncate">{tx.description}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {format(new Date(tx.transaction_date), "PPp")} • {tx.match_reason}
                      </p>
                    </div>
                    <Button onClick={() => setSelected(tx)} size="sm">
                      Review & Post
                    </Button>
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
    </div>
  );
}
