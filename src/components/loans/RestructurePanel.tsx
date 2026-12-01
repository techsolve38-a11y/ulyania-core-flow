import { useState } from "react";
import { CalendarClock, CheckCircle, Loader2, Repeat, XCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { kes } from "@/hooks/useLoanLimit";
import type { InstallmentRow, LoanRestructure } from "@/hooks/useLoanRestructures";

const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString() : "—");

function Changes({ r }: { r: LoanRestructure }) {
  const b = r.before_terms;
  const newDue = r.installments?.length ? r.installments[r.installments.length - 1].due_date : r.new_due_date;
  const rows: [string, string, string][] = [
    ["Balance", kes(b.balance), kes(b.new_balance ?? b.balance - r.penalty_waiver + r.restructure_fee)],
    ["Penalty", kes(b.outstanding_penalty), kes(b.outstanding_penalty - r.penalty_waiver)],
    ["Due date", fmtDate(b.due_date), newDue ? fmtDate(newDue) : "unchanged"],
  ];
  return (
    <div className="space-y-2 text-sm">
      <table className="w-full">
        <thead className="text-xs text-muted-foreground">
          <tr><th className="text-left font-normal" /><th className="text-right font-normal">Now</th><th className="text-right font-normal">Agreed</th></tr>
        </thead>
        <tbody>
          {rows.map(([k, a, c]) => (
            <tr key={k}><td className="py-0.5 text-muted-foreground">{k}</td><td className="text-right">{a}</td><td className="text-right font-medium">{c}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-2 text-xs">
        {r.penalty_waiver > 0 && <Badge variant="secondary">Waive {kes(r.penalty_waiver)} penalty</Badge>}
        {r.restructure_fee > 0 && <Badge variant="secondary">Fee {kes(r.restructure_fee)}</Badge>}
        {r.installments?.length ? <Badge variant="secondary">{r.installments.length} installments</Badge> : null}
      </div>
      {r.installments?.length ? (
        <div className="rounded border text-xs divide-y">
          {r.installments.map((i, n) => (
            <div key={n} className="flex justify-between px-2 py-1"><span>{fmtDate(i.due_date)}</span><span>{kes(i.amount)}</span></div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface Props {
  restructures: LoanRestructure[];
  schedule: InstallmentRow[];
  isAdmin: boolean;
  currentUserId: string | null;
  onChanged: () => void;
}

export function RestructurePanel({ restructures, schedule, isAdmin, currentUserId, onChanged }: Props) {
  const pending = restructures.find((r) => r.status === "pending") ?? null;
  const history = restructures.filter((r) => r.status !== "pending");
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");

  if (!pending && history.length === 0 && schedule.length === 0) return null;

  const approve = async () => {
    if (!pending) return;
    setBusy(true);
    const { error } = await supabase.rpc("approve_loan_restructure", { _restructure_id: pending.id });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Restructure approved and applied to the loan");
    onChanged();
  };

  const reject = async () => {
    if (!pending) return;
    setBusy(true);
    const { error } = await supabase.rpc("reject_loan_restructure", { _restructure_id: pending.id, _reason: reason.trim() });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(isAdmin ? "Restructure rejected" : "Proposal withdrawn");
    setRejectOpen(false);
    setReason("");
    onChanged();
  };

  const canWithdraw = !!pending && pending.proposed_by === currentUserId;

  return (
    <>
      {pending && (
        <Card className="border-warning/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Repeat className="w-5 h-5" />
              Restructure waiting for approval
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm">“{pending.agreement_notes}”</p>
            <p className="text-xs text-muted-foreground">
              Proposed by {pending.proposed_by_name ?? "staff"} on {new Date(pending.proposed_at).toLocaleString()}. Penalties are paused until it is decided.
            </p>
            <Changes r={pending} />
            {(isAdmin || canWithdraw) && (
              <div className="flex flex-wrap gap-2">
                {isAdmin && (
                  <Button onClick={approve} disabled={busy}>
                    {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle className="w-4 h-4 mr-2" />}
                    Approve
                  </Button>
                )}
                <Button variant="outline" onClick={() => setRejectOpen(true)} disabled={busy}>
                  <XCircle className="w-4 h-4 mr-2" />
                  {isAdmin ? "Reject" : "Withdraw"}
                </Button>
              </div>
            )}
            {!isAdmin && <p className="text-xs text-muted-foreground">An admin needs to approve this.</p>}
          </CardContent>
        </Card>
      )}

      {schedule.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="w-5 h-5" />
              Agreed Installment Plan
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground mb-3">
              Payments since the restructure fill installments in order. Penalties apply only while an installment is missed.
            </p>
            <div className="rounded-md border border-border overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">#</th>
                    <th className="text-left px-3 py-2 font-medium">Due date</th>
                    <th className="text-right px-3 py-2 font-medium">Amount</th>
                    <th className="text-right px-3 py-2 font-medium">Paid</th>
                    <th className="text-right px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {schedule.map((s) => (
                    <tr key={s.seq} className="border-t border-border">
                      <td className="px-3 py-2">{s.seq}</td>
                      <td className="px-3 py-2">{fmtDate(s.due_date)}</td>
                      <td className="px-3 py-2 text-right font-medium">{kes(s.amount)}</td>
                      <td className="px-3 py-2 text-right text-success">{kes(s.paid)}</td>
                      <td className="px-3 py-2 text-right">
                        <span className={cn(
                          "text-xs px-2 py-0.5 rounded border",
                          s.status === "paid" && "bg-success/10 text-success border-success/30",
                          s.status === "partly_paid" && "bg-warning/10 text-warning border-warning/30",
                          s.status === "missed" && "bg-destructive/10 text-destructive border-destructive/30",
                          s.status === "upcoming" && "bg-muted text-muted-foreground border-border",
                        )}>
                          {{ paid: "Paid", partly_paid: "Part paid", missed: "Missed", upcoming: "Upcoming" }[s.status] ?? s.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {history.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Repeat className="w-5 h-5" />
              Restructure History
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {history.map((r) => (
              <div key={r.id} className="space-y-2 border-b last:border-0 pb-4 last:pb-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={r.status === "approved" ? "default" : "outline"}>
                    {r.status === "approved" ? "Approved" : "Rejected"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    Proposed by {r.proposed_by_name ?? "staff"} {fmtDate(r.proposed_at)}
                    {r.reviewed_at && ` · ${r.status} by ${r.reviewed_by_name ?? "admin"} ${fmtDate(r.reviewed_at)}`}
                  </span>
                </div>
                <p className="text-sm">“{r.agreement_notes}”</p>
                {r.review_note && <p className="text-xs text-muted-foreground">Note: {r.review_note}</p>}
                {r.status === "approved" && <Changes r={r} />}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{isAdmin ? "Reject restructure" : "Withdraw proposal"}</DialogTitle>
            <DialogDescription>
              The loan stays as it is. Penalties paused while this was waiting will be charged on the next daily run.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="rs-reason">Reason</Label>
            <Textarea id="rs-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-[70px]" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={reject} disabled={busy || reason.trim().length < 3}>
              {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {isAdmin ? "Reject" : "Withdraw"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
