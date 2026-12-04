import { useState, useEffect, useCallback } from "react";
import { Shield, CreditCard, MessageSquare, Users, Building2, Gauge, FileInput } from "lucide-react";
import { GoogleFormDialog } from "@/components/settings/GoogleFormDialog";
import { LoanLimitsDialog } from "@/components/settings/LoanLimitsDialog";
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
import { useAppSettings, type LoanProduct } from "@/hooks/useAppSettings";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { Navigate } from "react-router-dom";

interface User {
  id: string;
  name: string;
  role: string;
  initials: string;
  phone?: string;
}

export default function Settings() {
  // Dialog open states
  const [orgDialogOpen, setOrgDialogOpen] = useState(false);
  const [feesDialogOpen, setFeesDialogOpen] = useState(false);
  const [smsDialogOpen, setSmsDialogOpen] = useState(false);
  const [usersDialogOpen, setUsersDialogOpen] = useState(false);
  const [productsDialogOpen, setProductsDialogOpen] = useState(false);
  const [limitsDialogOpen, setLimitsDialogOpen] = useState(false);
  const [formDialogOpen, setFormDialogOpen] = useState(false);

  const {
    loading,
    products,
    organization,
    fees,
    smsTemplates,
    smsToggles,
    loanLimitRules,
    saveSetting,
    saveProducts,
    setProductEnabled,
  } = useAppSettings();

  const { user: currentUser, loading: userLoading } = useCurrentUser();
  const isFieldOfficer = currentUser?.role === "field_officer";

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

  const handleSmsToggle = async (index: number, checked: boolean) => {
    const updated = smsToggles.map((t, i) => (i === index ? { ...t, enabled: checked } : t));
    try {
      await saveSetting("sms_toggles", updated);
      toast.success(`${smsToggles[index].label} notifications ${checked ? "enabled" : "disabled"}`);
    } catch (err) {
      console.error(err);
      toast.error("Could not save that change. You may not have permission.");
    }
  };

  const handleProductToggle = async (productId: string, checked: boolean) => {
    const product = products.find((p) => p.id === productId);
    try {
      await setProductEnabled(productId, checked);
      toast.success(`${product?.name} ${checked ? "enabled" : "disabled"}`);
    } catch (err) {
      console.error(err);
      toast.error("Could not save that change. You may not have permission.");
    }
  };

  const handleSaveProducts = async (updated: LoanProduct[]) => {
    try {
      await saveProducts(updated);
      toast.success("Loan products updated");
    } catch (err) {
      console.error(err);
      toast.error("Could not save loan products. You may not have permission.");
      throw err;
    }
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

  if (userLoading) {
    return null;
  }

  if (isFieldOfficer) {
    return <Navigate to="/" replace />;
  }

  if (loading) {
    return (
      <div className="space-y-6 max-w-3xl">
        <div className="page-header">
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Loading configuration...</p>
        </div>
      </div>
    );
  }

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
              <p className="text-muted-foreground">Registration fee (new clients)</p>
              <p className="font-medium">KES {fees.registrationFee}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Processing fee (every loan)</p>
              <p className="font-medium">KES {fees.processingFee}</p>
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

      {/* Loan Limits */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Gauge className="w-5 h-5 text-primary" />
            </div>
            <div>
              <CardTitle>Loan Limits</CardTitle>
              <CardDescription>How each client's maximum loan is worked out</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-muted-foreground">Starting limit</p>
              <p className="font-medium">KES {loanLimitRules.startingLimit.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Range</p>
              <p className="font-medium">KES {loanLimitRules.minLimit.toLocaleString()} – {loanLimitRules.maxLimit.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Each early installment</p>
              <p className="font-medium">+KES {loanLimitRules.earlyBonus.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Each on-time installment</p>
              <p className="font-medium">+KES {loanLimitRules.onTimeBonus.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Each late installment</p>
              <p className="font-medium">{loanLimitRules.latePenalty ? `−KES ${loanLimitRules.latePenalty.toLocaleString()}` : "Nothing"}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Most from one loan</p>
              <p className="font-medium">+KES {loanLimitRules.perLoanCap.toLocaleString()}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Installments are weekly from disbursement. Early = fully paid {loanLimitRules.earlyDays}+ days before the due
            date; on time = up to {loanLimitRules.lateGraceDays} day(s) after it, with up to KES{" "}
            {loanLimitRules.shortfallTolerance.toLocaleString()} short allowed. Increases are added once a client has
            repaid {loanLimitRules.unlockAfterLoans} loans. Restructured loans take off KES{" "}
            {loanLimitRules.restructurePenalty.toLocaleString()}. Admins can set a different limit on a client's page.
          </p>
          {currentUser?.role === "admin" && (
            <Button variant="outline" size="sm" onClick={() => setLimitsDialogOpen(true)}>
              Edit Rules
            </Button>
          )}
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
            {smsToggles.map((item, i) => (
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

      {/* Google Form */}
      {currentUser?.role === "admin" && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <FileInput className="w-5 h-5 text-primary" />
              </div>
              <div>
                <CardTitle>Google Form</CardTitle>
                <CardDescription>Salary-loan applications from a Google Form go straight to Review Applications</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Button variant="outline" size="sm" onClick={() => setFormDialogOpen(true)}>
              Connect a form
            </Button>
          </CardContent>
        </Card>
      )}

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
      <GoogleFormDialog open={formDialogOpen} onOpenChange={setFormDialogOpen} />
      <OrganizationDialog
        open={orgDialogOpen}
        onOpenChange={setOrgDialogOpen}
        organization={organization}
        onSave={async (data) => {
          try {
            await saveSetting("organization", data);
            toast.success("Organization updated");
          } catch (err) {
            console.error(err);
            toast.error("Could not save organization details. You may not have permission.");
          }
        }}
      />
      <FeesDialog
        open={feesDialogOpen}
        onOpenChange={setFeesDialogOpen}
        fees={fees}
        onSave={async (data) => {
          try {
            await saveSetting("fees", data);
            toast.success("Fees & penalties updated");
          } catch (err) {
            console.error(err);
            toast.error("Could not save fees. You may not have permission.");
          }
        }}
      />
      <LoanLimitsDialog
        open={limitsDialogOpen}
        onOpenChange={setLimitsDialogOpen}
        rules={loanLimitRules}
        onSave={async (data) => {
          try {
            await saveSetting("loan_limits", data);
            toast.success("Loan limit rules updated");
          } catch (err) {
            console.error(err);
            toast.error("Could not save. Only an admin can change loan limit rules.");
          }
        }}
      />
      <SmsTemplatesDialog
        open={smsDialogOpen}
        onOpenChange={setSmsDialogOpen}
        templates={smsTemplates}
        onSave={async (templates) => {
          try {
            await saveSetting("sms_templates", templates);
            toast.success("SMS templates updated");
          } catch (err) {
            console.error(err);
            toast.error("Could not save SMS templates. You may not have permission.");
          }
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
        onSave={handleSaveProducts}
      />

    </div>
  );
}
