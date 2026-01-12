import { BarChart3, Download, FileText, TrendingUp, Users, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const reports = [
  {
    id: "daily-collections",
    name: "Daily Collections Report",
    description: "Expected vs actual collections by officer",
    icon: TrendingUp,
    lastGenerated: "Today, 06:00",
    color: "text-success",
  },
  {
    id: "portfolio-status",
    name: "Portfolio Status Report",
    description: "Loan distribution by status and type",
    icon: BarChart3,
    lastGenerated: "Today, 06:00",
    color: "text-info",
  },
  {
    id: "par-report",
    name: "PAR Analysis Report",
    description: "Portfolio at risk by aging buckets",
    icon: AlertTriangle,
    lastGenerated: "Today, 06:00",
    color: "text-warning",
  },
  {
    id: "officer-performance",
    name: "Officer Performance Report",
    description: "Collection rates and client counts by officer",
    icon: Users,
    lastGenerated: "Today, 06:00",
    color: "text-primary",
  },
  {
    id: "penalty-report",
    name: "Penalties Report",
    description: "Accrued vs collected penalties",
    icon: FileText,
    lastGenerated: "Today, 06:00",
    color: "text-destructive",
  },
  {
    id: "sms-log",
    name: "SMS Delivery Log",
    description: "All system-triggered SMS messages",
    icon: FileText,
    lastGenerated: "Today, 06:00",
    color: "text-muted-foreground",
  },
];

export default function Reports() {
  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="page-header">
        <h1 className="page-title">Reports & Audit</h1>
        <p className="page-subtitle">
          Generate and download portfolio reports
        </p>
      </div>

      {/* Report cards grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {reports.map((report) => (
          <Card key={report.id} className="hover:shadow-md transition-shadow animate-fade-in">
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between">
                <div className={`w-10 h-10 rounded-lg bg-muted flex items-center justify-center ${report.color}`}>
                  <report.icon className="w-5 h-5" />
                </div>
              </div>
              <CardTitle className="text-base mt-3">{report.name}</CardTitle>
              <CardDescription className="text-sm">
                {report.description}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">
                  Last: {report.lastGenerated}
                </p>
                <Button variant="outline" size="sm">
                  <Download className="w-3 h-3 mr-1" />
                  Export
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Audit log preview */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Recent Audit Log</CardTitle>
          <CardDescription>
            System actions and user activities
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {[
              { action: "Loan L-2024-0156 disbursed", user: "System", time: "14:32:15" },
              { action: "Application A-2024-0089 submitted", user: "James Mwangi", time: "14:28:00" },
              { action: "Client C-2024-0001 status updated to Active", user: "System", time: "14:25:12" },
              { action: "Repayment TXN-002 recorded", user: "System", time: "09:15:42" },
              { action: "Login successful", user: "James Mwangi", time: "08:45:00" },
            ].map((log, i) => (
              <div key={i} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                <div>
                  <p className="text-sm text-foreground">{log.action}</p>
                  <p className="text-xs text-muted-foreground">by {log.user}</p>
                </div>
                <span className="text-xs text-muted-foreground font-mono">{log.time}</span>
              </div>
            ))}
          </div>
          <Button variant="link" className="mt-4 p-0 h-auto text-primary">
            View full audit log →
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
