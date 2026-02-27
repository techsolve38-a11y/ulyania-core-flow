import { useState, useEffect, useCallback } from "react";
import { Bell, Shield, CreditCard, MessageSquare, Users, Building2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { OrganizationDialog } from "@/components/settings/OrganizationDialog";
import { FeesDialog } from "@/components/settings/FeesDialog";
import { SmsTemplatesDialog } from "@/components/settings/SmsTemplatesDialog";
import { UsersDialog } from "@/components/settings/UsersDialog";
import { LoanProductsDialog } from "@/components/settings/LoanProductsDialog";

// Initial data state
const initialOrganization = { name: "Ulyania Investments Ltd", location: "Nairobi, Kenya" };

const initialFees = {
  newClientFee: 500,
  repeatClientFee: 300,
  penaltyRate: 20,
  penaltyCap: 75
};

const initialSmsTemplates = [
  { label: "Loan approval", template: "Dear {client_name}, your loan of KES {loan_amount} has been approved." },
  { label: "Loan disbursement", template: "Dear {client_name}, KES {loan_amount} has been sent to your M-Pesa." },
  { label: "Repayment reminder", template: "Dear {client_name}, your repayment of KES {balance} is due on {due_date}." },
  { label: "Missed repayment", template: "Dear {client_name}, we noticed you missed your repayment. Please pay KES {balance} asap." },
  { label: "Loan overdue", template: "Dear {client_name}, your loan is overdue. Outstanding: KES {balance}. Contact us immediately." },
  { label: "Restructuring approval", template: "Dear {client_name}, your loan restructuring request has been approved." },
  { label: "Loan closure", template: "Dear {client_name}, congratulations! Your loan has been fully repaid. Thank you!" }
];

interface User {
  id: string;
  name: string;
  role: string;
  initials: string;
  phone?: string;
}

const initialProducts = [
  { id: "1", name: "MSME - 2 Weeks", interestRate: 20, repaymentType: "weekly", enabled: true },
  { id: "2", name: "MSME - 4 Weeks", interestRate: 27, repaymentType: "weekly", enabled: true },
  { id: "3", name: "MSME - 6 Weeks", interestRate: 35, repaymentType: "weekly", enabled: true },
  { id: "4", name: "Salary Loan", interestRate: 25, repaymentType: "payroll", enabled: true }
];

export default function Settings() {
  // Dialog open states
  const [orgDialogOpen, setOrgDialogOpen] = useState(false);
  const [feesDialogOpen, setFeesDialogOpen] = useState(false);
  const [smsDialogOpen, setSmsDialogOpen] = useState(false);
  const [usersDialogOpen, setUsersDialogOpen] = useState(false);
  const [productsDialogOpen, setProductsDialogOpen] = useState(false);

  // Data states
  const [organization, setOrganization] = useState(initialOrganization);
  const [fees, setFees] = useState(initialFees);
  const [smsTemplates, setSmsTemplates] = useState(initialSmsTemplates);
  const [users, setUsers] = useState<User[]>([]);

  const fetchUsers = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke("manage-users", {
        body: { action: "list" },
      });
      if (error) throw error;
      if (data?.users) setUsers(data.users);
    } catch (err) {
      console.error("Failed to fetch users:", err);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);
  const [products, setProducts] = useState(initialProducts);
  const [smsSettings, setSmsSettings] = useState([
    { label: "Loan approval", enabled: true },
    { label: "Loan disbursement", enabled: true },
    { label: "Repayment reminder (1 day before)", enabled: true },
    { label: "Missed repayment", enabled: true },
    { label: "Loan overdue", enabled: true },
    { label: "Restructuring approval", enabled: true },
    { label: "Loan closure", enabled: true },
  ]);

  const handleSmsToggle = (index: number, checked: boolean) => {
    const updated = [...smsSettings];
    updated[index] = { ...updated[index], enabled: checked };
    setSmsSettings(updated);
    toast.success(`${updated[index].label} notifications ${checked ? "enabled" : "disabled"}`);
  };

  const handleProductToggle = (productId: string, checked: boolean) => {
    const updated = products.map(p => p.id === productId ? { ...p, enabled: checked } : p);
    setProducts(updated);
    const product = products.find(p => p.id === productId);
    toast.success(`${product?.name} ${checked ? "enabled" : "disabled"}`);
  };

  const getRepaymentLabel = (type: string) => {
    switch (type) {
      case "weekly": return "Weekly repayments";
      case "biweekly": return "Bi-weekly repayments";
      case "monthly": return "Monthly repayments";
      case "payroll": return "Payroll-aligned";
      default: return type;
    }
  };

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
              <p className="text-sm font-medium">{organization.name}</p>
              <p className="text-xs text-muted-foreground">{organization.location}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setOrgDialogOpen(true)}>Edit</Button>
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
            {products.map((product) => (
              <div key={product.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                <div>
                  <p className="text-sm font-medium">{product.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {product.interestRate}% interest • {getRepaymentLabel(product.repaymentType)}
                  </p>
                </div>
                <Switch 
                  checked={product.enabled} 
                  onCheckedChange={(checked) => handleProductToggle(product.id, checked)}
                />
              </div>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => setProductsDialogOpen(true)}>
            Manage Products
          </Button>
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
              <p className="font-medium">KES {fees.newClientFee}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Repeat Client Fee</p>
              <p className="font-medium">KES {fees.repeatClientFee}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Penalty Rate</p>
              <p className="font-medium">KES {fees.penaltyRate}/day</p>
            </div>
            <div>
              <p className="text-muted-foreground">Penalty Cap</p>
              <p className="font-medium">{fees.penaltyCap}% of interest</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setFeesDialogOpen(true)}>
            Edit Rules
          </Button>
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
            {smsSettings.map((item, i) => (
              <div key={i} className="flex items-center justify-between">
                <Label htmlFor={`sms-${i}`} className="text-sm font-normal">
                  {item.label}
                </Label>
                <Switch 
                  id={`sms-${i}`} 
                  checked={item.enabled}
                  onCheckedChange={(checked) => handleSmsToggle(i, checked)}
                />
              </div>
            ))}
          </div>
          <Separator />
          <Button variant="outline" size="sm" onClick={() => setSmsDialogOpen(true)}>
            Edit Templates
          </Button>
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
            {users.map((user) => (
              <div key={user.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-medium">
                    {user.initials}
                  </div>
                  <div>
                    <p className="text-sm font-medium">{user.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {user.role === "field_officer" ? "Field Officer" : user.role === "back_office" ? "Credit Manager" : "Admin"}
                    </p>
                  </div>
                </div>
                <span className="text-xs px-2 py-1 rounded bg-secondary text-secondary-foreground">
                  {user.role === "field_officer" ? "Field Officer" : user.role === "back_office" ? "Back Office" : "Admin"}
                </span>
              </div>
            ))}
          </div>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => setUsersDialogOpen(true)}>
            Manage Users
          </Button>
        </CardContent>
      </Card>

      {/* Dialogs */}
      <OrganizationDialog
        open={orgDialogOpen}
        onOpenChange={setOrgDialogOpen}
        organization={organization}
        onSave={(data) => {
          setOrganization(data);
          toast.success("Organization updated");
        }}
      />
      <FeesDialog
        open={feesDialogOpen}
        onOpenChange={setFeesDialogOpen}
        fees={fees}
        onSave={(data) => {
          setFees(data);
          toast.success("Fees & penalties updated");
        }}
      />
      <SmsTemplatesDialog
        open={smsDialogOpen}
        onOpenChange={setSmsDialogOpen}
        templates={smsTemplates}
        onSave={(templates) => {
          setSmsTemplates(templates);
          toast.success("SMS templates updated");
        }}
      />
      <UsersDialog
        open={usersDialogOpen}
        onOpenChange={setUsersDialogOpen}
        users={users}
        onUsersChanged={fetchUsers}
      />
      <LoanProductsDialog
        open={productsDialogOpen}
        onOpenChange={setProductsDialogOpen}
        products={products}
        onSave={(updatedProducts) => {
          setProducts(updatedProducts);
          toast.success("Loan products updated");
        }}
      />
    </div>
  );
}
