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
  { key: "startingLimit", label: "Starting limit (KES)", hint: "For a client with no repaid loans" },
  { key: "stepUp", label: "Increase per on-time loan (KES)", hint: "Added for each loan repaid on time" },
  { key: "stepDown", label: "Decrease per late/restructured loan (KES)", hint: "Taken off for each late or restructured loan" },
  { key: "graceDays", label: "Grace days", hint: "Repaid within this many days after the due date counts as on time" },
  { key: "minLimit", label: "Lowest limit (KES)", hint: "The automatic limit never goes below this" },
  { key: "maxLimit", label: "Highest limit (KES)", hint: "The automatic limit never goes above this" },
];

export function LoanLimitsDialog({ open, onOpenChange, rules, onSave }: Props) {
  const [form, setForm] = useState<LoanLimitRules>(rules);
  useEffect(() => { if (open) setForm(rules); }, [open, rules]);

  const invalid = Object.values(form).some((v) => !Number.isFinite(v) || v < 0) || form.minLimit > form.maxLimit;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Loan limit rules</DialogTitle>
          <DialogDescription>
            Each client's automatic limit is worked out from their repayment history. Changes apply to all clients
            straight away, except those whose limit an admin has set by hand.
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
                value={form[f.key]}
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
