import { useState } from "react";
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
  const overrideValid = overrideReason.trim().length >= 10;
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
      const { data: { user } } = await supabase.auth.getUser();

      const { data: loan, error: loanErr } = await supabase
        .from("loans")
        .insert({
          client_id: application.client_id,
          client_code: application.client_code,
          loan_application_id: application.id,
          principal: application.principal,
          interest_amount: application.interest_amount,
          processing_fee: application.processing_fee,
          total_due: application.total_due,
          outstanding_principal: application.principal,
          outstanding_interest: application.interest_amount,
          outstanding_penalty: 0,
          disbursed_at: new Date(disbursedAt).toISOString(),
          due_date: new Date(dueDate).toISOString(),
          status: "active",
          duplicate_override_reason: hasOutstanding && overrideValid ? overrideReason.trim() : null,
        })
        .select()
        .single();
      if (loanErr) throw loanErr;

      const { error: appErr } = await supabase
        .from("loan_applications")
        .update({ status: "active", disbursed_loan_id: loan.id })
        .eq("id", application.id);
      if (appErr) throw appErr;

      // Mirror disbursement to ledger so it shows up in transaction history
      await supabase.from("transactions").insert({
        transaction_date: new Date(disbursedAt).toISOString(),
        description: `Disbursement to ${application.client_code} — KES ${application.principal.toLocaleString()}`,
        debit: application.principal,
        credit: 0,
        running_balance: 0,
        match_status: "posted",
        match_confidence: 1,
        match_reason: "Loan disbursement",
        client_id: application.client_id,
        loan_id: loan.id,
        created_by: user?.id ?? null,
        posted_at: new Date().toISOString(),
        posted_by: user?.id ?? null,
      });

      toast.success("Loan disbursed");
      onDisbursed(loan.id);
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
