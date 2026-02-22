import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, FileText, Upload, Camera, AlertCircle, Loader2 } from "lucide-react";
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

export default function Applications() {
  const [step, setStep] = useState(1);
  const [addClientOpen, setAddClientOpen] = useState(false);
  const [selectedClient, setSelectedClient] = useState("");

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

  const selectedClientData = clients?.find(c => c.client_code === selectedClient);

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
              <Button onClick={() => setStep(2)} disabled={!selectedClient}>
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
              <Select>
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
              />
              <p className="text-xs text-muted-foreground">
                Minimum: KES 5,000 • Maximum: KES 500,000
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="purpose">Loan Purpose</Label>
              <Textarea
                id="purpose"
                placeholder="Describe how the loan will be used..."
                className="min-h-[80px]"
              />
            </div>

            <div className="p-4 rounded-lg bg-secondary/50 space-y-2">
              <p className="text-sm font-medium text-foreground">Calculated Terms</p>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-muted-foreground">Principal:</span>
                  <span className="ml-2 font-medium">KES 25,000</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Interest:</span>
                  <span className="ml-2 font-medium">KES 5,000 (20%)</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Processing Fee:</span>
                  <span className="ml-2 font-medium">KES 500</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Total Due:</span>
                  <span className="ml-2 font-medium text-primary">KES 30,500</span>
                </div>
              </div>
            </div>

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button onClick={() => setStep(3)}>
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
              {/* ID Document */}
              <div className="border-2 border-dashed border-border rounded-lg p-6 text-center hover:border-primary/50 transition-colors cursor-pointer">
                <Camera className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">National ID</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Front and back photos
                </p>
                <Button variant="outline" size="sm" className="mt-3">
                  <Upload className="w-3 h-3 mr-1" />
                  Upload
                </Button>
              </div>

              {/* Business Photo */}
              <div className="border-2 border-dashed border-border rounded-lg p-6 text-center hover:border-primary/50 transition-colors cursor-pointer">
                <Camera className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">Business Photo</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Shop or workspace
                </p>
                <Button variant="outline" size="sm" className="mt-3">
                  <Upload className="w-3 h-3 mr-1" />
                  Upload
                </Button>
              </div>

              {/* Application Form */}
              <div className="border-2 border-dashed border-border rounded-lg p-6 text-center hover:border-primary/50 transition-colors cursor-pointer">
                <FileText className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">Application Form</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Signed physical form (PDF/Image)
                </p>
                <Button variant="outline" size="sm" className="mt-3">
                  <Upload className="w-3 h-3 mr-1" />
                  Upload
                </Button>
              </div>

              {/* Guarantor ID */}
              <div className="border-2 border-dashed border-border rounded-lg p-6 text-center hover:border-primary/50 transition-colors cursor-pointer">
                <Camera className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">Guarantor ID</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Required for new clients
                </p>
                <Button variant="outline" size="sm" className="mt-3">
                  <Upload className="w-3 h-3 mr-1" />
                  Upload
                </Button>
              </div>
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
                    <span className="ml-2">MSME - 2 Weeks</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Principal:</span>
                    <span className="ml-2">KES 25,000</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Interest:</span>
                    <span className="ml-2">KES 5,000 (20%)</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Total:</span>
                    <span className="ml-2 font-medium">KES 30,500</span>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-secondary/50">
                <h4 className="text-sm font-medium text-foreground mb-2">Documents</h4>
                <ul className="text-sm text-muted-foreground space-y-1">
                  <li>✓ National ID uploaded</li>
                  <li>✓ Business photo uploaded</li>
                  <li>✓ Application form uploaded</li>
                  <li>✓ Guarantor ID uploaded</li>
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
              <Button className="bg-success hover:bg-success/90">
                Submit Application
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
