import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from "recharts";

const data = [
  { name: "Active", value: 156, color: "hsl(142, 76%, 36%)" },
  { name: "Overdue", value: 23, color: "hsl(0, 72%, 51%)" },
  { name: "Pending", value: 18, color: "hsl(38, 92%, 50%)" },
  { name: "Closed", value: 89, color: "hsl(215, 16%, 47%)" },
];

export function LoanStatusChart() {
  return (
    <div className="metric-card">
      <h3 className="text-sm font-medium text-muted-foreground mb-4">
        Loan Portfolio by Status
      </h3>
      <div className="h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={50}
              outerRadius={75}
              paddingAngle={2}
              dataKey="value"
            >
              {data.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                backgroundColor: "hsl(var(--card))",
                border: "1px solid hsl(var(--border))",
                borderRadius: "8px",
                fontSize: "12px",
              }}
            />
            <Legend
              iconType="circle"
              iconSize={8}
              wrapperStyle={{ fontSize: "12px" }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
