import { useClientCredit } from "@/hooks/useClientCredit";
import { useMemo, useState } from "react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { CheckCircle2 } from "lucide-react";
import { parseOutgoing } from "../../../supabase/functions/_shared/sms_rules";
import { useQuery } from "@tanstack/react-query";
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
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

type FeesMode = "deducted" | "paid_outside" | "collect_later";
const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
const last9 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-9);
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 1));
function namesMatch(a: string, b: string) {
  const A = words(a), B = words(b);
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n >= Math.min(2, A.size, B.size) && n > 0;
}

export function DisburseLoanDialog({ application, open, onOpenChange, onDisbursed }: Props) {
  const dueFrom = (start: Date) => {
    const d = new Date(start);
    // Salary loans: due on the 2nd of next month
    if ((application.loan_type ?? "").toLowerCase().includes("salary")) d.setMonth(d.getMonth() + 1, 2);
    else d.setDate(d.getDate() + (application.duration_weeks || 4) * 7);
    return d;
  };
  const today = new Date();

  const [disbursedAt, setDisbursedAt] = useState(isoDate(today));
  const [dueDate, setDueDate] = useState(isoDate(dueFrom(today)));
  const [dueTouched, setDueTouched] = useState(false);
  const [payoutText, setPayoutText] = useState("");
  const [feesMode, setFeesMode] = useState<FeesMode | null>(null);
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
  const { credit: heldCredit } = useClientCredit(open ? application.client_id : null);
  const overrideValid = overrideReason.trim().length >= 10;

  // Fees the client should pay before this payout: registration (first loan) + processing,
  // less any fee set aside from an earlier overpayment.
  const { data: feesDue } = useQuery({
    queryKey: ["fees-due-before-payout", application.client_id],
    enabled: open && !!application.client_id,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("client_fees_due_before_payout", { _client_id: application.client_id! });
      if (error) throw error;
      return data as unknown as {
        is_new: boolean; registration: number; processing: number; prepaid: number; to_pay: number;
        paid_items: { amount: number; at: string; ref: string | null; reason: string | null }[];
      };
    },
  });
  const { data: client } = useQuery({
    queryKey: ["client-contact", application.client_id],
    enabled: open && !!application.client_id,
    queryFn: async () => {
      const { data, error } = await supabase.from("clients").select("name, phone, mpesa_phone").eq("id", application.client_id!).single();
      if (error) throw error;
      return data;
    },
  });
  const toPay = Number(feesDue?.to_pay ?? 0);

  // The bank / M-Pesa payout message, read in the browser with the same rules as the SMS paste.
  const payout = useMemo(() => (payoutText.trim() ? parseOutgoing(payoutText) : null), [payoutText]);
  const payoutChecks = useMemo(() => {
    if (!payout) return null;
    const phoneOk = !!payout.phone && !!client &&
      [client.phone, client.mpesa_phone].some((p) => last9(p) && last9(p) === last9(payout.phone));
    const nameOk = !!payout.payee_name && !!client?.name && namesMatch(payout.payee_name, client.name);
    const amount = payout.amount;
    const kind: "full" | "fees_deducted" | "other" =
      Math.abs(amount - application.principal) < 1 ? "full"
        : toPay > 0 && Math.abs(amount - (application.principal - toPay)) < 1 ? "fees_deducted" : "other";
    return { phoneOk, nameOk, recipientOk: phoneOk || nameOk, kind };
  }, [payout, client, application.principal, toPay]);

  const applyPayout = (text: string) => {
    setPayoutText(text);
    const po = text.trim() ? parseOutgoing(text) : null;
    if (!po) return;
    if (po.transaction_date) {
      const day = po.transaction_date.slice(0, 10);
      setDisbursedAt(day);
      if (!dueTouched) setDueDate(isoDate(dueFrom(new Date(`${day}T12:00:00`))));
    }
    const amount = po.amount;
    if (toPay > 0 && Math.abs(amount - (application.principal - toPay)) < 1) setFeesMode("deducted");
    else if (Math.abs(amount - application.principal) < 1 && feesMode === "deducted") setFeesMode(null);
  };
  const needFeeChoice = toPay > 0 && !feesMode;
  const blockedByDuplicate = hasOutstanding && !(isAdmin && overrideValid);

  const handleConfirm = async () => {
    if (!isAdmin) { toast.error("Only an admin can disburse loans"); return; }
    if (!application.client_id || !application.client_code) {
      toast.error("Application missing client");
      return;
    }
    if (needFeeChoice) { toast.error("Choose how the remaining fees are handled"); return; }
    if (payoutText.trim() && !payout) { toast.error("Couldn't read the payout message. Check it, or clear it."); return; }
    if (blockedByDuplicate) {
      toast.error(duplicateWarning || "This client already has an outstanding loan.");
      return;
    }
    setSubmitting(true);
    try {
      const { data: loanId, error } = await supabase.rpc("disburse_approved_loan", {
        _application_id: application.id,
        // Exact time from the payout message (Kenyan time) when there is one.
        _disbursed_at: payout?.transaction_date && payout.transaction_date.slice(0, 10) === disbursedAt
          ? new Date(`${payout.transaction_date}+03:00`).toISOString()
          : new Date(`${disbursedAt}T12:00:00+03:00`).toISOString(),
        _due_date: new Date(`${dueDate}T12:00:00+03:00`).toISOString(),
        _override_reason: hasOutstanding && overrideValid ? overrideReason.trim() : null,
        _fees_mode: toPay > 0 ? feesMode! : "collect_later",
        _payout: payout
          ? {
              amount: payout.amount, mpesa_code: payout.mpesa_code, bank_ref: payout.bank_ref,
              phone: payout.phone, payee_name: payout.payee_name, message: payoutText.trim().slice(0, 2000),
            }
          : null,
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
      <DialogContent className="sm:max-w-md grid-cols-[minmax(0,1fr)] max-h-[90vh] overflow-y-auto">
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

          {!isAdmin && (
            <Alert className="border-warning/40 bg-warning/10">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="text-sm">Only an admin can disburse loans. You can check the details below.</AlertDescription>
            </Alert>
          )}

          {feesDue && (
            <div className="rounded-md border p-3 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">Fees for this loan</p>
                {toPay > 0
                  ? <span className="text-xs font-medium text-warning">{kes(toPay)} still to pay</span>
                  : <span className="text-xs font-medium text-success flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Paid in full</span>}
              </div>
              <div className="text-xs space-y-0.5">
                {feesDue.is_new && <p className="flex justify-between"><span className="text-muted-foreground">Registration (new client)</span><span>{kes(feesDue.registration)}</span></p>}
                <p className="flex justify-between"><span className="text-muted-foreground">Processing</span><span>{kes(feesDue.processing)}</span></p>
                {(feesDue.paid_items ?? []).map((it, i) => (
                  <p key={i} className="flex justify-between text-success">
                    <span>Paid {new Date(it.at).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" })}{it.ref ? ` · ${it.ref}` : ""}</span>
                    <span>−{kes(Number(it.amount))}</span>
                  </p>
                ))}
                <p className="flex justify-between border-t pt-1 font-medium"><span>Still to pay</span><span>{kes(toPay)}</span></p>
              </div>
              {toPay > 0 && (
                <RadioGroup value={feesMode ?? ""} onValueChange={(v) => setFeesMode(v as FeesMode)} className="pt-1 gap-2">
                  <label className="flex items-start gap-2">
                    <RadioGroupItem value="deducted" className="mt-0.5" />
                    <span>Deducted from the payout <span className="block text-xs text-muted-foreground">Client receives {kes(application.principal - toPay)}</span></span>
                  </label>
                  <label className="flex items-start gap-2">
                    <RadioGroupItem value="paid_outside" className="mt-0.5" />
                    <span>Client already paid it <span className="block text-xs text-muted-foreground">Paid outside the system (cash, another account)</span></span>
                  </label>
                  <label className="flex items-start gap-2">
                    <RadioGroupItem value="collect_later" className="mt-0.5" />
                    <span>Collect later <span className="block text-xs text-muted-foreground">Taken from their next payment</span></span>
                  </label>
                </RadioGroup>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">Payout message from the bank (optional)</Label>
            <Textarea
              value={payoutText}
              onChange={(e) => applyPayout(e.target.value)}
              placeholder="Paste the 'Your transaction of Kshs… has been credited to…' message"
              className="min-h-[70px] text-xs"
            />
            {payoutText.trim() && !payout && (
              <p className="text-xs text-destructive">Couldn't read a payout in this message.</p>
            )}
            {payout && payoutChecks && (
              <div className="rounded-md border p-2 text-xs space-y-1">
                <p className="flex justify-between"><span className="text-muted-foreground">Sent</span><span className="font-medium">{kes(payout.amount)}</span></p>
                <p className="flex justify-between gap-2"><span className="text-muted-foreground">To</span><span className="text-right">{[payout.payee_name, payout.phone ? "0" + payout.phone.slice(3) : null].filter(Boolean).join(" · ")}</span></p>
                {payout.mpesa_code && <p className="flex justify-between"><span className="text-muted-foreground">M-Pesa code</span><span className="font-mono">{payout.mpesa_code}</span></p>}
                {payoutChecks.recipientOk
                  ? <p className="text-success flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Sent to {client?.name} ({payoutChecks.phoneOk ? "phone matches" : "name matches"})</p>
                  : <p className="text-destructive">This doesn't look like {client?.name ?? "this client"}'s phone or name. Check before confirming.</p>}
                {payoutChecks.kind === "fees_deducted" && <p className="text-success">Amount = loan less {kes(toPay)} fees, so fees were deducted from the payout.</p>}
                {payoutChecks.kind === "full" && <p className="text-muted-foreground">Full loan amount sent{toPay > 0 ? ", so fees weren't deducted." : "."}</p>}
                {payoutChecks.kind === "other" && <p className="text-destructive">Amount sent differs from the loan ({kes(application.principal)}){toPay > 0 ? ` and from the loan less fees (${kes(application.principal - toPay)})` : ""}. Check before confirming.</p>}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Disbursement date</Label>
              <Input type="date" value={disbursedAt} onChange={(e) => {
                setDisbursedAt(e.target.value);
                if (!dueTouched && e.target.value) setDueDate(isoDate(dueFrom(new Date(`${e.target.value}T12:00:00`))));
              }} />
            </div>
            <div>
              <Label className="text-xs">Due date</Label>
              <Input type="date" value={dueDate} onChange={(e) => { setDueDate(e.target.value); setDueTouched(true); }} />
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

          {heldCredit > 0 && (
            <p className="text-sm rounded-md border p-2">
              KES {heldCredit.toLocaleString()} held credit will be applied to this loan.
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            This creates a live loan with outstanding balances. The application moves to "active".
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>Cancel</Button>
          <Button onClick={handleConfirm} disabled={submitting || blockedByDuplicate || !isAdmin || needFeeChoice || (!!payoutText.trim() && !payout)}>
            {submitting && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            Confirm disbursement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
