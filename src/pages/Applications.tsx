import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, AlertCircle } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { DocumentUploadCard } from "@/components/applications/DocumentUploadCard";
import { AddClientDialog } from "@/components/clients/AddClientDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useClientOutstandingLoans, outstandingWarningText } from "@/hooks/useClientOutstandingLoans";
import { useClientLoanLimit, explainLimit, kes } from "@/hooks/useLoanLimit";
import { useAppSettings } from "@/hooks/useAppSettings";

export default function Applications() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [addClientOpen, setAddClientOpen] = useState(false);
  const [selectedClient, setSelectedClient] = useState("");
  const [loanType, setLoanType] = useState("");
  const [principal, setPrincipal] = useState("");
  const [purpose, setPurpose] = useState("");
  const [uploads, setUploads] = useState<Record<string, string[]>>({});
  const addUpload = (key: string, path: string) =>
    setUploads((u) => ({ ...u, [key]: [...(u[key] || []), path] }));
  const removeUpload = (key: string, path: string) =>
    setUploads((u) => {
      const next = (u[key] || []).filter((p) => p !== path);
      const copy = { ...u };
      if (next.length) copy[key] = next;
      else delete copy[key];
      return copy;
    });
  const [submitting, setSubmitting] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const { data: clients, isLoading: clientsLoading, refetch: refetchClients } = useQuery({
    queryKey: ["clients-for-application"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("*")
        .order("name", { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  const handleClientRegistered = async () => {
    const { data } = await refetchClients();
    // Auto-select the latest client (most recently created)
    if (data && data.length > 0) {
      const latest = [...data].sort((a, b) => 
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )[0];
      setSelectedClient(latest.client_code);
    }
  };

  // Opened from a client's page ("Create New Loan"): preselect that client.
  const [searchParams] = useSearchParams();
  const presetClientId = searchParams.get("clientId");
  useEffect(() => {
    if (!presetClientId || selectedClient || !clients) return;
    const match = clients.find((c) => c.id === presetClientId);
    if (match) setSelectedClient(match.client_code);
  }, [presetClientId, clients, selectedClient]);

  const selectedClientData = clients?.find(c => c.client_code === selectedClient);
  const { user: currentUser } = useCurrentUser();
  const isAdmin = currentUser?.role === "admin";
  const { loans: outstandingLoans, hasOutstanding, totalOutstanding } =
    useClientOutstandingLoans(selectedClientData?.id);
  const duplicateWarning = outstandingWarningText(outstandingLoans, totalOutstanding);
  const overrideValid = overrideReason.trim().length >= 10;
  const blockedByDuplicate = hasOutstanding && !(isAdmin && overrideValid);

  const loanTypes: Record<string, { label: string; interest: number; weeks: number }> = {
    "msme-2w": { label: "MSME - 2 Weeks", interest: 0.20, weeks: 2 },
    "msme-4w": { label: "MSME - 4 Weeks", interest: 0.27, weeks: 4 },
    "msme-6w": { label: "MSME - 6 Weeks", interest: 0.35, weeks: 6 },
    "salary": { label: "Salary Loan", interest: 0.25, weeks: 4 },
  };

  const principalNum = parseFloat(principal) || 0;
  const { data: loanLimit } = useClientLoanLimit(selectedClientData?.id);
  const [limitOverrideReason, setLimitOverrideReason] = useState("");
  const aboveLimit = !!loanLimit && principalNum > loanLimit.limit;
  const limitOverrideValid = limitOverrideReason.trim().length >= 10;
  const blockedByLimit = aboveLimit && !(isAdmin && limitOverrideValid);
  const selectedLoan = loanTypes[loanType];
  const interestAmount = selectedLoan ? principalNum * selectedLoan.interest : 0;
  const { fees } = useAppSettings();
  const processingFee = fees.processingFee;
  // Total due = principal + interest only. Processing fee is collected separately at disbursement.
  const totalDue = principalNum + interestAmount;

  const handleSubmit = async () => {
    if (!selectedClientData || !selectedLoan) return;
    if (blockedByDuplicate) {
      toast.error(duplicateWarning);
      return;
    }
    if (blockedByLimit) {
      toast.error(`Amount is above this client's loan limit of ${kes(loanLimit?.limit)}`);
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.from("loan_applications").insert({
        client_id: selectedClientData.id,
        client_code: selectedClientData.client_code,
        loan_type: loanType,
        principal: principalNum,
        interest_rate: selectedLoan.interest,
        interest_amount: interestAmount,
        processing_fee: processingFee,
        total_due: totalDue,
        duration_weeks: selectedLoan.weeks,
        purpose: purpose || null,
        documents: hasOutstanding && overrideValid
          ? { ...uploads, duplicate_override_reason: overrideReason.trim() }
          : uploads,
        status: "applied",
        ...(aboveLimit && isAdmin && limitOverrideValid ? { limit_override_reason: limitOverrideReason.trim() } : {}),
      });
      if (error) throw error;

      toast.success("Application submitted successfully! Go to Review Applications to approve it.");
      navigate("/applications/list");
    } catch (err: any) {
      toast.error(err.message || "Failed to submit application");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Page header */}
      <div className="page-header">
        <h1 className="page-title">New Loan Application</h1>
        <p className="page-subtitle">
          Submit a new MSME or Salary loan application
        </p>
      </div>

      {/* Real-time notice */}
      <Alert className="border-info/30 bg-info/5">
        <AlertCircle className="h-4 w-4 text-info" />
        <AlertDescription className="text-info">
          All applications are validated in real-time. Ensure stable internet connection.
        </AlertDescription>
      </Alert>

      {/* Progress steps */}
      <div className="flex items-center gap-2">
        {[1, 2, 3, 4].map((s) => (
          <div key={s} className="flex items-center">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                s === step
                  ? "bg-primary text-primary-foreground"
                  : s < step
                  ? "bg-success text-success-foreground"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {s}
            </div>
            {s < 4 && (
              <div
                className={`w-12 sm:w-20 h-1 mx-2 rounded ${
                  s < step ? "bg-success" : "bg-muted"
                }`}
              />
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground mb-6">
        <span>Client</span>
        <span>Loan Details</span>
        <span>Documents</span>
        <span>Review</span>
      </div>

      {/* Step 1: Client Selection */}
      {step === 1 && (
        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle>Client Information</CardTitle>
            <CardDescription>
              Select an existing client or register a new one
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="client">Select Client</Label>
              <Select value={selectedClient} onValueChange={setSelectedClient}>
                <SelectTrigger>
                  <SelectValue placeholder={clientsLoading ? "Loading clients..." : "Search or select client..."} />
                </SelectTrigger>
                <SelectContent>
                  {clients?.map((client) => (
                    <SelectItem key={client.id} value={client.client_code}>
                      {client.name} ({client.client_code})
                    </SelectItem>
                  ))}
                  {(!clients || clients.length === 0) && !clientsLoading && (
                    <div className="px-2 py-4 text-sm text-center text-muted-foreground">
                      No clients registered yet
                    </div>
                  )}
                </SelectContent>
              </Select>
            </div>

            {hasOutstanding && (
              <Alert className="border-destructive/40 bg-destructive/5">
                <AlertCircle className="h-4 w-4 text-destructive" />
                <AlertDescription className="space-y-3">
                  <p className="text-sm text-destructive">{duplicateWarning}</p>
                  {isAdmin ? (
                    <div className="space-y-2">
                      <Label htmlFor="override" className="text-xs">
                        Admin override reason (min 10 characters)
                      </Label>
                      <Textarea
                        id="override"
                        placeholder="Explain why this client may take another loan..."
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        className="min-h-[60px]"
                      />
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      A new loan cannot be issued until the current one is cleared. Contact an admin if an override is needed.
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            )}



            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground">Or register new</span>
              </div>
            </div>

            <Button variant="outline" className="w-full" onClick={() => setAddClientOpen(true)}>
              <Plus className="w-4 h-4 mr-2" />
              Register New Client
            </Button>
            <AddClientDialog open={addClientOpen} onOpenChange={setAddClientOpen} onSuccess={handleClientRegistered} />

            <div className="flex justify-end pt-4">
              <Button onClick={() => setStep(2)} disabled={!selectedClient || blockedByDuplicate}>
                Continue
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Loan Details */}
      {step === 2 && (
        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle>Loan Details</CardTitle>
            <CardDescription>
              Specify the loan type and amount
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="loanType">Loan Type</Label>
              <Select value={loanType} onValueChange={setLoanType}>
                <SelectTrigger>
                  <SelectValue placeholder="Select loan type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="msme-2w">MSME - 2 Weeks (20% interest)</SelectItem>
                  <SelectItem value="msme-4w">MSME - 4 Weeks (27% interest)</SelectItem>
                  <SelectItem value="msme-6w">MSME - 6 Weeks (35% interest)</SelectItem>
                  <SelectItem value="salary">Salary Loan (25% flat)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="principal">Principal Amount (KES)</Label>
              <Input
                id="principal"
                type="number"
                placeholder="e.g., 25000"
                min="5000"
                max="500000"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {loanLimit
                  ? <>This client's loan limit: <span className="font-medium text-foreground">{kes(loanLimit.limit)}</span>{loanLimit.override != null ? " (set by admin)" : ""}</>
                  : "Minimum: KES 5,000 • Maximum: KES 500,000"}
              </p>
            </div>

            {aboveLimit && loanLimit && (
              <Alert className="border-destructive/40 bg-destructive/5">
                <AlertCircle className="h-4 w-4 text-destructive" />
                <AlertDescription className="space-y-3">
                  <p className="text-sm text-destructive">
                    {kes(principalNum)} is above this client's loan limit of {kes(loanLimit.limit)}.
                  </p>
                  <p className="text-xs text-muted-foreground">{explainLimit(loanLimit)}</p>
                  {isAdmin ? (
                    <div className="space-y-2">
                      <Label htmlFor="limit-override" className="text-xs">Admin override reason (min 10 characters)</Label>
                      <Textarea
                        id="limit-override"
                        placeholder="Why this client may borrow above their limit..."
                        value={limitOverrideReason}
                        onChange={(e) => setLimitOverrideReason(e.target.value)}
                        className="min-h-[60px]"
                      />
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Lower the amount, or ask an admin to approve a higher amount.
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="purpose">Loan Purpose</Label>
              <Textarea
                id="purpose"
                placeholder="Describe how the loan will be used..."
                className="min-h-[80px]"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
              />
            </div>

            {principalNum > 0 && selectedLoan && (
              <div className="p-4 rounded-lg bg-secondary/50 space-y-2">
                <p className="text-sm font-medium text-foreground">Calculated Terms</p>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <span className="text-muted-foreground">Principal:</span>
                    <span className="ml-2 font-medium">KES {principalNum.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Interest:</span>
                    <span className="ml-2 font-medium">KES {interestAmount.toLocaleString()} ({(selectedLoan.interest * 100)}%)</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Processing Fee:</span>
                    <span className="ml-2 font-medium">KES {processingFee.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Total Due:</span>
                    <span className="ml-2 font-medium text-primary">KES {totalDue.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button onClick={() => setStep(3)} disabled={!loanType || !principal || blockedByLimit}>
                Continue
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Documents */}
      {step === 3 && (
        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle>Document Upload</CardTitle>
            <CardDescription>
              Upload required KYC documents and application forms
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <DocumentUploadCard
                label="National ID"
                description="Take the front, then the back"
                icon="camera"
                folder="national-id"
                slotLabels={["Front", "Back"]}
                paths={uploads["national-id"]}
                onUploaded={(path) => addUpload("national-id", path)}
                onRemoved={(path) => removeUpload("national-id", path)}
              />
              <DocumentUploadCard
                label="Business Photo"
                description="Shop or workspace"
                icon="camera"
                folder="business-photo"
                paths={uploads["business-photo"]}
                onUploaded={(path) => addUpload("business-photo", path)}
                onRemoved={(path) => removeUpload("business-photo", path)}
              />
              <DocumentUploadCard
                label="Application Form"
                description="Signed physical form (PDF/Image)"
                icon="file"
                folder="application-form"
                paths={uploads["application-form"]}
                onUploaded={(path) => addUpload("application-form", path)}
                onRemoved={(path) => removeUpload("application-form", path)}
              />
              <DocumentUploadCard
                label="Guarantor ID"
                description="Take the front, then the back"
                icon="camera"
                folder="guarantor-id"
                slotLabels={["Front", "Back"]}
                paths={uploads["guarantor-id"]}
                onUploaded={(path) => addUpload("guarantor-id", path)}
                onRemoved={(path) => removeUpload("guarantor-id", path)}
              />
            </div>

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button onClick={() => setStep(4)}>
                Continue
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 4: Review */}
      {step === 4 && (
        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle>Review & Submit</CardTitle>
            <CardDescription>
              Verify all information before submitting
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-secondary/50">
                <h4 className="text-sm font-medium text-foreground mb-2">Client</h4>
                <p className="text-sm text-muted-foreground">
                  {selectedClientData ? `${selectedClientData.name} (${selectedClientData.client_code})` : "No client selected"}
                </p>
              </div>

              <div className="p-4 rounded-lg bg-secondary/50">
                <h4 className="text-sm font-medium text-foreground mb-2">Loan Details</h4>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <span className="text-muted-foreground">Type:</span>
                    <span className="ml-2">{selectedLoan?.label || "—"}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Principal:</span>
                    <span className="ml-2">KES {principalNum.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Interest:</span>
                    <span className="ml-2">KES {interestAmount.toLocaleString()} ({selectedLoan ? (selectedLoan.interest * 100) : 0}%)</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Total:</span>
                    <span className="ml-2 font-medium">KES {totalDue.toLocaleString()}</span>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-secondary/50">
                <h4 className="text-sm font-medium text-foreground mb-2">Documents</h4>
                <ul className="text-sm text-muted-foreground space-y-1">
                  {[
                    { key: "national-id", label: "National ID", twoSided: true },
                    { key: "business-photo", label: "Business photo", twoSided: false },
                    { key: "application-form", label: "Application form", twoSided: false },
                    { key: "guarantor-id", label: "Guarantor ID", twoSided: true },
                  ].map(({ key, label, twoSided }) => {
                    const count = uploads[key]?.length || 0;
                    return (
                      <li key={key}>
                        {count > 0 ? "✓" : "✗"} {label}{" "}
                        {count > 0 ? `— ${count} ${count === 1 ? "photo" : "photos"}` : "missing"}
                        {twoSided && count === 1 && (
                          <span className="text-warning"> (only one side taken)</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>

            <Alert className="border-warning/30 bg-warning/5">
              <AlertCircle className="h-4 w-4 text-warning" />
              <AlertDescription className="text-sm">
                By submitting, you confirm that all information is accurate. This application will be sent for credit review.
              </AlertDescription>
            </Alert>

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => setStep(3)}>
                Back
              </Button>
              <Button className="bg-success hover:bg-success/90" onClick={handleSubmit} disabled={submitting || blockedByDuplicate}>
                {submitting ? "Submitting..." : "Submit Application"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
