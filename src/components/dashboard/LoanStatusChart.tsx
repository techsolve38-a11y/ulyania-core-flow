import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from "recharts";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const COLORS: Record<string, string> = {
  Active: "hsl(142, 76%, 36%)",
  Overdue: "hsl(0, 72%, 51%)",
  Pending: "hsl(38, 92%, 50%)",
  Closed: "hsl(215, 16%, 47%)",
};

export function LoanStatusChart() {
  const { data = [] } = useQuery({
    queryKey: ["dashboard", "loan-status"],
    queryFn: async () => {
      const { data: loans } = await supabase.from("loans").select("status").neq("status", "reversed");
      const counts: Record<string, number> = { Active: 0, Overdue: 0, Pending: 0, Closed: 0 };
      (loans ?? []).forEach((l: any) => {
        const s = String(l.status || "").toLowerCase();
        if (s === "active") counts.Active++;
        else if (s === "overdue") counts.Overdue++;
        else if (s === "closed" || s === "paid" || s === "settled") counts.Closed++;
        else counts.Pending++;
      });
      return Object.entries(counts).map(([name, value]) => ({ name, value, color: COLORS[name] }));
    },
  });

  const total = data.reduce((s, d) => s + d.value, 0);

  return (
    <div className="metric-card">
      <h3 className="text-sm font-medium text-muted-foreground mb-4">Loan Portfolio by Status</h3>
      <div className="h-[200px]">
        {total === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
            No loans yet
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={data} cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={2} dataKey="value">
                {data.map((entry, index) => (<Cell key={`cell-${index}`} fill={entry.color} />))}
              </Pie>
              <Tooltip
                contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }}
              />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: "12px" }} />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
