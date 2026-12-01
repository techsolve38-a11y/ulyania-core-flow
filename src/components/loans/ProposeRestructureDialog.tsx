import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { kes } from "@/hooks/useLoanLimit";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loan: {
    id: string;
    outstanding_principal: number;
    outstanding_interest: number;
    outstanding_penalty: number;
    due_date: string | null;
  };
  onProposed: () => void;
}

type Mode = "due_date" | "installments";
type Frequency = "weekly" | "fortnightly" | "monthly";
interface Line { due_date: string; amount: string }

const todayISO = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA");
};
const addMonths = (iso: string, months: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setMonth(d.getMonth() + months);
  return d.toLocaleDateString("en-CA");
};
// End of the chosen day in Kenyan time.
const endOfDayEAT = (iso: string) => `${iso}T23:59:00+03:00`;

function buildPlan(total: number, count: number, first: string, freq: Frequency): Line[] {
  if (count < 1 || total <= 0 || !first) return [];
  const each = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => {
    const date = freq === "monthly" ? addMonths(first, i) : addDays(first, i * (freq === "weekly" ? 7 : 14));
    const amount = i === count - 1 ? Math.round((total - each * (count - 1)) * 100) / 100 : each;
    return { due_date: date, amount: String(amount) };
  });
}

export function ProposeRestructureDialog({ open, onOpenChange, loan, onProposed }: Props) {
  const [notes, setNotes] = useState("");
  const [waiver, setWaiver] = useState("0");
  const [fee, setFee] = useState("0");
  const [mode, setMode] = useState<Mode>("installments");
  const [dueDate, setDueDate] = useState(addDays(todayISO(), 14));
  const [count, setCount] = useState("4");
  const [freq, setFreq] = useState<Frequency>("weekly");
  const [firstDate, setFirstDate] = useState(addDays(todayISO(), 7));
  const [lines, setLines] = useState<Line[]>([]);
  const [saving, setSaving] = useState(false);

  const balance = loan.outstanding_principal + loan.outstanding_interest + loan.outstanding_penalty;
  const waiverNum = Math.max(0, Number(waiver) || 0);
  const feeNum = Math.max(0, Number(fee) || 0);
  const newBalance = Math.round((balance - waiverNum + feeNum) * 100) / 100;
  const planTotal = useMemo(() => lines.reduce((s, l) => s + (Number(l.amount) || 0), 0), [lines]);
  const planMismatch = mode === "installments" && Math.abs(planTotal - newBalance) > 1;

  useEffect(() => {
    if (open) {
      setNotes(""); setWaiver("0"); setFee("0"); setMode("installments");
      setDueDate(addDays(todayISO(), 14)); setCount("4"); setFreq("weekly"); setFirstDate(addDays(todayISO(), 7));
    }
  }, [open]);

  // Regenerate the plan when its inputs change.
  useEffect(() => {
    setLines(buildPlan(newBalance, Math.min(52, Math.max(1, parseInt(count) || 1)), firstDate, freq));
  }, [newBalance, count, firstDate, freq]);

  const errors: string[] = [];
  if (notes.trim().length < 10) errors.push("Describe the agreement (at least 10 characters).");
  if (waiverNum > loan.outstanding_penalty + 0.009) errors.push(`Waiver can't be more than the penalty of ${kes(loan.outstanding_penalty)}.`);
  if (mode === "due_date" && (!dueDate || dueDate <= todayISO())) errors.push("Pick a new due date after today.");
  if (mode === "installments") {
    if (lines.length === 0) errors.push("Add at least one installment.");
    if (lines.some((l) => !l.due_date || l.due_date < todayISO() || !(Number(l.amount) > 0))) errors.push("Every installment needs a date from today on and an amount.");
    if (lines.some((l, i) => i > 0 && l.due_date <= lines[i - 1].due_date)) errors.push("Installment dates must be in order.");
    if (planMismatch) errors.push(`Installments add up to ${kes(planTotal)}, but the new balance is ${kes(newBalance)}.`);
  }

  const submit = async () => {
    if (errors.length) { toast.error(errors[0]); return; }
    setSaving(true);
    const { error } = await supabase.rpc("propose_loan_restructure", {
      _loan_id: loan.id,
      _agreement_notes: notes.trim(),
      _penalty_waiver: waiverNum,
      _restructure_fee: feeNum,
      ...(mode === "due_date"
        ? { _new_due_date: endOfDayEAT(dueDate) }
        : { _installments: lines.map((l) => ({ due_date: l.due_date, amount: Number(l.amount) })) }),
    });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Restructure proposed. An admin needs to approve it.");
    onOpenChange(false);
    onProposed();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Propose loan restructure</DialogTitle>
          <DialogDescription>
            Record what was agreed with the client. Nothing changes until an admin approves it.
            Penalties pause while it waits for approval.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm rounded-lg bg-muted/50 p-3">
            <div><p className="text-muted-foreground text-xs">Principal</p><p className="font-medium">{kes(loan.outstanding_principal)}</p></div>
            <div><p className="text-muted-foreground text-xs">Interest</p><p className="font-medium">{kes(loan.outstanding_interest)}</p></div>
            <div><p className="text-muted-foreground text-xs">Penalty</p><p className="font-medium">{kes(loan.outstanding_penalty)}</p></div>
            <div><p className="text-muted-foreground text-xs">Balance now</p><p className="font-semibold">{kes(balance)}</p></div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="rs-notes">Agreement with the client</Label>
            <Textarea id="rs-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-[70px]"
              placeholder="e.g. Business closed for 3 weeks after a fire. Agreed to pay in 4 weekly installments; penalties waived." />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="rs-waiver">Waive penalty (KES)</Label>
                {loan.outstanding_penalty > 0 && (
                  <button type="button" className="text-xs text-primary hover:underline" onClick={() => setWaiver(String(loan.outstanding_penalty))}>
                    Waive all
                  </button>
                )}
              </div>
              <Input id="rs-waiver" type="number" min={0} max={loan.outstanding_penalty} value={waiver}
                onChange={(e) => setWaiver(e.target.value)} disabled={loan.outstanding_penalty <= 0} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rs-fee">Restructure fee / extra interest (KES)</Label>
              <Input id="rs-fee" type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span className="text-muted-foreground">New balance to repay</span>
            <span className="text-lg font-semibold">{kes(newBalance)}</span>
          </div>

          <div className="space-y-3">
            <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
              <TabsList className="grid grid-cols-2 w-full">
                <TabsTrigger value="installments">Installment plan</TabsTrigger>
                <TabsTrigger value="due_date">New due date</TabsTrigger>
              </TabsList>
            </Tabs>

            {mode === "due_date" ? (
              <div className="space-y-2">
                <Label htmlFor="rs-due">Pay the full balance by</Label>
                <Input id="rs-due" type="date" min={addDays(todayISO(), 1)} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                {loan.due_date && (
                  <p className="text-xs text-muted-foreground">Currently due {new Date(loan.due_date).toLocaleDateString()}.</p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="rs-count" className="text-xs">Number of installments</Label>
                    <Input id="rs-count" type="number" min={1} max={52} value={count} onChange={(e) => setCount(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Every</Label>
                    <Select value={freq} onValueChange={(v) => setFreq(v as Frequency)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="weekly">Week</SelectItem>
                        <SelectItem value="fortnightly">2 weeks</SelectItem>
                        <SelectItem value="monthly">Month</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rs-first" className="text-xs">First payment</Label>
                    <Input id="rs-first" type="date" min={todayISO()} value={firstDate} onChange={(e) => setFirstDate(e.target.value)} />
                  </div>
                </div>

                <div className="rounded-md border divide-y">
                  {lines.map((l, i) => (
                    <div key={i} className="flex items-center gap-2 p-2">
                      <span className="w-6 text-xs text-muted-foreground">{i + 1}</span>
                      <Input type="date" className="h-8" value={l.due_date}
                        onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, due_date: e.target.value } : x)))} />
                      <Input type="number" className="h-8 w-32" value={l.amount}
                        onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Remove installment"
                        onClick={() => setLines(lines.filter((_, j) => j !== i))} disabled={lines.length <= 1}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between text-sm">
                  <Button type="button" variant="outline" size="sm" onClick={() => {
                    const last = lines[lines.length - 1]?.due_date || firstDate;
                    setLines([...lines, { due_date: freq === "monthly" ? addMonths(last, 1) : addDays(last, freq === "weekly" ? 7 : 14), amount: "0" }]);
                  }}>
                    <Plus className="w-4 h-4 mr-1" /> Add installment
                  </Button>
                  <span className={planMismatch ? "text-destructive font-medium" : "text-muted-foreground"}>
                    Total {kes(planTotal)}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Penalties are only charged while an installment is missed.
                </p>
              </div>
            )}
          </div>

          {errors.length > 0 && notes.trim().length >= 10 && (
            <ul className="text-sm text-destructive list-disc list-inside">
              {errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving || errors.length > 0}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Send for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
