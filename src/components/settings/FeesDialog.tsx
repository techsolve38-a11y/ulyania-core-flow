import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface FeesData {
  registrationFee: number;
  processingFee: number;
  penaltyRate: number;
  penaltyCap: number;
}

interface FeesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fees: FeesData;
  onSave: (data: FeesData) => void;
}

export function FeesDialog({ open, onOpenChange, fees, onSave }: FeesDialogProps) {
  const [registrationFee, setRegistrationFee] = useState(fees.registrationFee);
  const [processingFee, setProcessingFee] = useState(fees.processingFee);
  const [penaltyRate, setPenaltyRate] = useState(fees.penaltyRate);
  const [penaltyCap, setPenaltyCap] = useState(fees.penaltyCap);

  useEffect(() => {
    if (open) {
      setRegistrationFee(fees.registrationFee);
      setProcessingFee(fees.processingFee);
      setPenaltyRate(fees.penaltyRate);
      setPenaltyCap(fees.penaltyCap);
    }
  }, [open, fees]);

  const handleSave = () => {
    onSave({ registrationFee, processingFee, penaltyRate, penaltyCap });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Fees & Penalties</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="registration-fee">Registration fee — new clients (KES)</Label>
              <Input
                id="registration-fee"
                type="number"
                value={registrationFee}
                onChange={(e) => setRegistrationFee(Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="processing-fee">Processing fee — every loan (KES)</Label>
              <Input
                id="processing-fee"
                type="number"
                value={processingFee}
                onChange={(e) => setProcessingFee(Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="penalty-rate">Penalty Rate (KES/day)</Label>
              <Input
                id="penalty-rate"
                type="number"
                value={penaltyRate}
                onChange={(e) => setPenaltyRate(Number(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="penalty-cap">Penalty Cap (%)</Label>
              <Input
                id="penalty-cap"
                type="number"
                value={penaltyCap}
                onChange={(e) => setPenaltyCap(Number(e.target.value))}
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave}>Save Changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
