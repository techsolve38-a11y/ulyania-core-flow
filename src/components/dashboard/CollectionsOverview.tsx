import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CollectionsOverview() {
  const { data = [] } = useQuery({
    queryKey: ["dashboard", "weekly-collections"],
    queryFn: async () => {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - 6);

      const [txRes, loansRes] = await Promise.all([
        supabase.from("transactions").select("credit, fee_amount, transaction_date").eq("match_status", "posted").gt("credit", 0).gte("transaction_date", start.toISOString()),
        supabase.from("loans").select("total_due, due_date").gte("due_date", start.toISOString()).lte("due_date", new Date().toISOString()),
      ]);

       if (txRes.error) throw txRes.error;
       if (loansRes.error) throw loansRes.error;
       const buckets = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start); d.setDate(start.getDate() + i);
        return { day: DAY_LABELS[d.getDay()], date: d, expected: 0, collected: 0 };
      });

      (txRes.data ?? []).forEach((t: any) => {
        const td = new Date(t.transaction_date);
        const idx = Math.floor((td.getTime() - start.getTime()) / 86400000);
        if (idx >= 0 && idx < 7) buckets[idx].collected += Number(t.credit || 0) - Number(t.fee_amount || 0);
      });
      (loansRes.data ?? []).forEach((l: any) => {
        if (!l.due_date) return;
        const td = new Date(l.due_date);
        const idx = Math.floor((td.getTime() - start.getTime()) / 86400000);
        if (idx >= 0 && idx < 7) buckets[idx].expected += Number(l.total_due || 0);
      });

      return buckets.map(({ day, expected, collected }) => ({ day, expected, collected }));
    },
  });

  const hasData = data.some(d => d.expected > 0 || d.collected > 0);

  return (
    <div className="metric-card">
      <h3 className="text-sm font-medium text-muted-foreground mb-4">Weekly Collections (KES)</h3>
      <div className="h-[220px]">
        {!hasData ? (
          <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
            No collections in the last 7 days
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} tickFormatter={(v) => `${v / 1000}k`} />
              <Tooltip
                contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }}
                formatter={(value: number) => [`KES ${value.toLocaleString()}`, ""]}
              />
              <Bar dataKey="expected" name="Expected" fill="hsl(var(--muted))" radius={[4, 4, 0, 0]} maxBarSize={24} />
              <Bar dataKey="collected" name="Collected" fill="hsl(var(--success))" radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex items-center justify-center gap-6 mt-4 text-xs">
        <div className="flex items-center gap-2"><span className="w-3 h-3 rounded bg-muted" /><span className="text-muted-foreground">Expected</span></div>
        <div className="flex items-center gap-2"><span className="w-3 h-3 rounded bg-success" /><span className="text-muted-foreground">Collected</span></div>
      </div>
    </div>
  );
}
