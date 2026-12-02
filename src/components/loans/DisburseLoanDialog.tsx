import { useClientCredit } from "@/hooks/useClientCredit";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle } from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useClientOutstandingLoans, outstandingWarningText } from "@/hooks/useClientOutstandingLoans";

interface Props {
  application: {
    id: string;
    client_id: string | null;
    client_code: string | null;
    loan_type?: string | null;
    principal: number;
    interest_amount: number;
    processing_fee: number;
    total_due: number;
    duration_weeks: number | null;
    documents?: any;
  };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDisbursed: (loanId: string) => void;
}

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function DisburseLoanDialog({ application, open, onOpenChange, onDisbursed }: Props) {
  const today = new Date();
  const defaultDue = new Date(today);
  if (application.loan_type === "salary") {
    // Salary loans: due on the 2nd of next month
    defaultDue.setMonth(defaultDue.getMonth() + 1, 2);
  } else {
    defaultDue.setDate(defaultDue.getDate() + (application.duration_weeks || 4) * 7);
  }

  const [disbursedAt, setDisbursedAt] = useState(isoDate(today));
  const [dueDate, setDueDate] = useState(isoDate(defaultDue));
  const [submitting, setSubmitting] = useState(false);
  const [overrideReason, setOverrideReason] = useState<string>(
    typeof application.documents?.duplicate_override_reason === "string"
      ? application.documents.duplicate_override_reason
      : "",
  );
  const { user: currentUser } = useCurrentUser();
  const isAdmin = currentUser?.role === "admin";
  const { loans: outstandingLoans, hasOutstanding, totalOutstanding } =
    useClientOutstandingLoans(open ? application.client_id : null);
  const duplicateWarning = outstandingWarningText(outstandingLoans, totalOutstanding);
  const { credit: heldCredit, feePrepaid } = useClientCredit(open ? application.client_id : null);
  const overrideValid = overrideReason.trim().length >= 10;

  // Fees the client should pay before this payout: registration (first loan) + processing,
  // less any fee set aside from an earlier overpayment.
  const { data: feesDue } = useQuery({
    queryKey: ["fees-due-before-payout", application.client_id],
    enabled: open && !!application.client_id,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("client_fees_due_before_payout", { _client_id: application.client_id! });
      if (error) throw error;
      return data as unknown as { is_new: boolean; registration: number; processing: number; prepaid: number; to_pay: number };
    },
  });
  const [feesPaid, setFeesPaid] = useState(true);
  const blockedByDuplicate = hasOutstanding && !(isAdmin && overrideValid);

  const handleConfirm = async () => {
    if (!application.client_id || !application.client_code) {
      toast.error("Application missing client");
      return;
    }
    if (blockedByDuplicate) {
      toast.error(duplicateWarning || "This client already has an outstanding loan.");
      return;
    }
    setSubmitting(true);
    try {
      const { data: loanId, error } = await supabase.rpc("disburse_approved_loan", {
        _application_id: application.id,
        _disbursed_at: new Date(disbursedAt).toISOString(),
        _due_date: new Date(dueDate).toISOString(),
        _override_reason: hasOutstanding && overrideValid ? overrideReason.trim() : null,
        _fees_paid_before_payout: feesPaid,
      });
      if (error) throw error;

      toast.success("Loan disbursed");
      onDisbursed(loanId);
    } catch (e: any) {
      toast.error(e.message || "Failed to disburse");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Disburse Loan</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-muted-foreground">Principal</p>
              <p className="font-semibold">KES {application.principal.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Interest</p>
              <p className="font-semibold">KES {application.interest_amount.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Fee</p>
              <p className="font-semibold">KES {application.processing_fee.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Total due</p>
              <p className="font-semibold">KES {application.total_due.toLocaleString()}</p>
            </div>
          </div>

          {feesDue && (
            <div className="rounded-md border p-3 space-y-2 text-sm">
              <p className="font-medium">Fees for this loan</p>
              <div className="text-xs text-muted-foreground space-y-0.5">
                {feesDue.is_new && <p>Registration (new client): KES {Number(feesDue.registration).toLocaleString()}</p>}
                <p>Processing: KES {Number(feesDue.processing).toLocaleString()}</p>
                {Number(feesDue.prepaid) > 0 && (
                  <p>Already set aside from an earlier overpayment: −KES {Number(feesDue.prepaid).toLocaleString()}</p>
                )}
              </div>
              {Number(feesDue.to_pay) > 0 ? (
                <label className="flex items-start gap-2 pt-1">
                  <Checkbox checked={feesPaid} onCheckedChange={(v) => setFeesPaid(!!v)} className="mt-0.5" />
                  <span>
                    Client paid <span className="font-semibold">KES {Number(feesDue.to_pay).toLocaleString()}</span> in fees before payout
                    <span className="block text-xs text-muted-foreground">
                      Untick if not yet paid — it will be taken from their next overpayment.
                    </span>
                  </span>
                </label>
              ) : (
                <p className="text-xs text-success">Fees fully covered by money set aside earlier — nothing to pay.</p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Disbursement date</Label>
              <Input type="date" value={disbursedAt} onChange={(e) => setDisbursedAt(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Due date</Label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          {hasOutstanding && (
            <Alert className="border-destructive/40 bg-destructive/5">
              <AlertCircle className="h-4 w-4 text-destructive" />
              <AlertDescription className="space-y-2">
                <p className="text-sm text-destructive">{duplicateWarning}</p>
                {isAdmin ? (
                  <div className="space-y-2">
                    <Label className="text-xs">Admin override reason (min 10 characters)</Label>
                    <Textarea
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Explain why this client may receive another loan..."
                      className="min-h-[60px]"
                    />
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Only an admin can override and disburse a second loan.
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {(heldCredit > 0 || feePrepaid > 0) && (
            <p className="text-sm rounded-md border p-2">
              {feePrepaid > 0 && <>Processing fee of KES {feePrepaid.toLocaleString()} already paid from a previous overpayment. </>}
              {heldCredit > 0 && <>KES {heldCredit.toLocaleString()} held credit will be applied to this loan.</>}
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            This creates a live loan with outstanding balances. The application moves to "active".
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>Cancel</Button>
          <Button onClick={handleConfirm} disabled={submitting || blockedByDuplicate}>
            {submitting && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            Confirm disbursement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
