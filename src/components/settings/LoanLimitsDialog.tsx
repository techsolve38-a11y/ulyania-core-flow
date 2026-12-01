import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { LoanLimitRules } from "@/hooks/useLoanLimit";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rules: LoanLimitRules;
  onSave: (rules: LoanLimitRules) => void;
}

const FIELDS: { key: keyof LoanLimitRules; label: string; hint: string }[] = [
  { key: "startingLimit", label: "Starting limit (KES)", hint: "Every client starts here" },
  { key: "unlockAfterLoans", label: "Repaid loans before increases", hint: "Increases are only added after this many loans are repaid" },
  { key: "earlyBonus", label: "Per early installment (KES)", hint: "Installment fully paid well before its due date" },
  { key: "earlyDays", label: "Days before due = early", hint: "Paid at least this many days before the due date" },
  { key: "onTimeBonus", label: "Per on-time installment (KES)", hint: "Paid on the due date or just before" },
  { key: "lateGraceDays", label: "Grace days after due", hint: "Paid within this many days after the due date still counts as on time" },
  { key: "latePenalty", label: "Per late installment (KES)", hint: "Taken off for each late installment. 0 = late just earns nothing" },
  { key: "shortfallTolerance", label: "Allowed shortfall (KES)", hint: "An installment this much short still counts as paid" },
  { key: "perLoanCap", label: "Most one loan can add (KES)", hint: "Cap on the increase from a single loan" },
  { key: "restructurePenalty", label: "Per restructured loan (KES)", hint: "Taken off for each restructured loan" },
  { key: "minLimit", label: "Lowest limit (KES)", hint: "The automatic limit never goes below this" },
  { key: "maxLimit", label: "Highest limit (KES)", hint: "The automatic limit never goes above this" },
];

export function LoanLimitsDialog({ open, onOpenChange, rules, onSave }: Props) {
  const [form, setForm] = useState<LoanLimitRules>(rules);
  useEffect(() => { if (open) setForm(rules); }, [open, rules]);

  const invalid = FIELDS.map((f) => form[f.key] as number).some((v) => !Number.isFinite(v) || v < 0) || form.minLimit > form.maxLimit;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Loan limit rules</DialogTitle>
          <DialogDescription>
            Each weekly installment a client pays early or on time adds to their limit. Changes apply to all
            clients straight away, except those whose limit an admin has set by hand.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
          {FIELDS.map((f) => (
            <div key={f.key} className="space-y-1">
              <Label htmlFor={`ll-${f.key}`}>{f.label}</Label>
              <Input
                id={`ll-${f.key}`}
                type="number"
                min={0}
                value={form[f.key] ?? 0}
                onChange={(e) => setForm({ ...form, [f.key]: Number(e.target.value) })}
              />
              <p className="text-xs text-muted-foreground">{f.hint}</p>
            </div>
          ))}
        </div>
        {form.minLimit > form.maxLimit && (
          <p className="text-sm text-destructive">The lowest limit can't be above the highest limit.</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={invalid} onClick={() => { onSave(form); onOpenChange(false); }}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
