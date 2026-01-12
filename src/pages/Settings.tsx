import { Bell, Shield, CreditCard, MessageSquare, Users, Building2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

export default function Settings() {
  return (
    <div className="space-y-6 max-w-3xl">
      {/* Page header */}
      <div className="page-header">
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">
          Manage system configuration and preferences
        </p>
      </div>

      {/* Organization */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Building2 className="w-5 h-5 text-primary" />
            </div>
            <div>
              <CardTitle>Organization</CardTitle>
              <CardDescription>Company details and branding</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Ulyania Investments Ltd</p>
              <p className="text-xs text-muted-foreground">Nairobi, Kenya</p>
            </div>
            <Button variant="outline" size="sm">Edit</Button>
          </div>
        </CardContent>
      </Card>

      {/* Loan Products */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-success/10 flex items-center justify-center">
              <CreditCard className="w-5 h-5 text-success" />
            </div>
            <div>
              <CardTitle>Loan Products</CardTitle>
              <CardDescription>Configure loan types and terms</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div>
                <p className="text-sm font-medium">MSME - 2 Weeks</p>
                <p className="text-xs text-muted-foreground">20% interest • Weekly repayments</p>
              </div>
              <Switch defaultChecked />
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div>
                <p className="text-sm font-medium">MSME - 4 Weeks</p>
                <p className="text-xs text-muted-foreground">27% interest • Weekly repayments</p>
              </div>
              <Switch defaultChecked />
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div>
                <p className="text-sm font-medium">MSME - 6 Weeks</p>
                <p className="text-xs text-muted-foreground">35% interest • Weekly repayments</p>
              </div>
              <Switch defaultChecked />
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div>
                <p className="text-sm font-medium">Salary Loan</p>
                <p className="text-xs text-muted-foreground">25% flat • Payroll-aligned</p>
              </div>
              <Switch defaultChecked />
            </div>
          </div>
          <Button variant="outline" size="sm">Manage Products</Button>
        </CardContent>
      </Card>

      {/* Fees & Penalties */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-warning/10 flex items-center justify-center">
              <Shield className="w-5 h-5 text-warning" />
            </div>
            <div>
              <CardTitle>Fees & Penalties</CardTitle>
              <CardDescription>Processing fees and penalty rules</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-muted-foreground">New Client Fee</p>
              <p className="font-medium">KES 500</p>
            </div>
            <div>
              <p className="text-muted-foreground">Repeat Client Fee</p>
              <p className="font-medium">KES 300</p>
            </div>
            <div>
              <p className="text-muted-foreground">Penalty Rate</p>
              <p className="font-medium">KES 20/day</p>
            </div>
            <div>
              <p className="text-muted-foreground">Penalty Cap</p>
              <p className="font-medium">75% of interest</p>
            </div>
          </div>
          <Button variant="outline" size="sm">Edit Rules</Button>
        </CardContent>
      </Card>

      {/* SMS Configuration */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-info/10 flex items-center justify-center">
              <MessageSquare className="w-5 h-5 text-info" />
            </div>
            <div>
              <CardTitle>SMS Notifications</CardTitle>
              <CardDescription>Automated message triggers</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3">
            {[
              { label: "Loan approval", enabled: true },
              { label: "Loan disbursement", enabled: true },
              { label: "Repayment reminder (1 day before)", enabled: true },
              { label: "Missed repayment", enabled: true },
              { label: "Loan overdue", enabled: true },
              { label: "Restructuring approval", enabled: true },
              { label: "Loan closure", enabled: true },
            ].map((item, i) => (
              <div key={i} className="flex items-center justify-between">
                <Label htmlFor={`sms-${i}`} className="text-sm font-normal">
                  {item.label}
                </Label>
                <Switch id={`sms-${i}`} defaultChecked={item.enabled} />
              </div>
            ))}
          </div>
          <Separator />
          <Button variant="outline" size="sm">Edit Templates</Button>
        </CardContent>
      </Card>

      {/* Users & Roles */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Users className="w-5 h-5 text-primary" />
            </div>
            <div>
              <CardTitle>Users & Roles</CardTitle>
              <CardDescription>Manage team access</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-medium">
                  JM
                </div>
                <div>
                  <p className="text-sm font-medium">James Mwangi</p>
                  <p className="text-xs text-muted-foreground">Field Officer</p>
                </div>
              </div>
              <span className="text-xs px-2 py-1 rounded bg-secondary text-secondary-foreground">
                Active
              </span>
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-success/20 flex items-center justify-center text-xs font-medium">
                  AO
                </div>
                <div>
                  <p className="text-sm font-medium">Alice Otieno</p>
                  <p className="text-xs text-muted-foreground">Credit Manager</p>
                </div>
              </div>
              <span className="text-xs px-2 py-1 rounded bg-secondary text-secondary-foreground">
                Active
              </span>
            </div>
          </div>
          <Button variant="outline" size="sm" className="mt-4">
            Manage Users
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
