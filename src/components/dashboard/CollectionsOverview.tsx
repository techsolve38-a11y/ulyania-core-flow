import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

const data = [
  { day: "Mon", expected: 45000, collected: 42000 },
  { day: "Tue", expected: 52000, collected: 48500 },
  { day: "Wed", expected: 48000, collected: 51000 },
  { day: "Thu", expected: 55000, collected: 45000 },
  { day: "Fri", expected: 60000, collected: 58000 },
  { day: "Sat", expected: 35000, collected: 32000 },
  { day: "Sun", expected: 20000, collected: 18500 },
];

export function CollectionsOverview() {
  return (
    <div className="metric-card">
      <h3 className="text-sm font-medium text-muted-foreground mb-4">
        Weekly Collections (KES)
      </h3>
      <div className="h-[220px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={4}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
              tickFormatter={(value) => `${value / 1000}k`}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "hsl(var(--card))",
                border: "1px solid hsl(var(--border))",
                borderRadius: "8px",
                fontSize: "12px",
              }}
              formatter={(value: number) => [`KES ${value.toLocaleString()}`, ""]}
            />
            <Bar
              dataKey="expected"
              name="Expected"
              fill="hsl(var(--muted))"
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
            />
            <Bar
              dataKey="collected"
              name="Collected"
              fill="hsl(var(--success))"
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center justify-center gap-6 mt-4 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-muted" />
          <span className="text-muted-foreground">Expected</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-success" />
          <span className="text-muted-foreground">Collected</span>
        </div>
      </div>
    </div>
  );
}
