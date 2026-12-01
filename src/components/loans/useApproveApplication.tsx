import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { fetchClientLoanLimit, kes } from "@/hooks/useLoanLimit";

interface AppToApprove {
  id: string;
  client_id: string | null;
  principal: number;
  limit_override_by?: string | null;
}

/**
 * Approves a loan application, checking the client's loan limit first.
 * Above the limit: admins are asked for a reason; others are told to ask an admin.
 * The database enforces the same rule, so this is only for a clear message.
 */
export function useApproveApplication(isAdmin: boolean, onApproved: () => void) {
  const [pending, setPending] = useState<{ app: AppToApprove; limit: number } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const doApprove = async (app: AppToApprove, overrideReason?: string) => {
    setBusy(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("loan_applications")
      .update({
        status: "approved",
        approved_at: new Date().toISOString(),
        approved_by: user?.id ?? null,
        ...(overrideReason ? { limit_override_reason: overrideReason } : {}),
      })
      .eq("id", app.id);
    setBusy(false);
    if (error) { toast.error(error.message); return false; }
    toast.success("Application approved");
    onApproved();
    return true;
  };

  const approve = async (app: AppToApprove) => {
    if (app.client_id && !app.limit_override_by) {
      try {
        const limit = await fetchClientLoanLimit(app.client_id);
        if (limit && Number(app.principal) > limit.limit) {
          if (!isAdmin) {
            toast.error(`${kes(app.principal)} is above this client's limit of ${kes(limit.limit)}. An admin must approve it.`);
            return;
          }
          setReason("");
          setPending({ app, limit: limit.limit });
          return;
        }
      } catch {
        // Fall through: the database check still applies.
      }
    }
    await doApprove(app);
  };

  const dialog = (
    <Dialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Above loan limit</DialogTitle>
          <DialogDescription>
            {pending && <>This application is for {kes(pending.app.principal)}, above the client's limit of {kes(pending.limit)}. Approving it needs a reason, which is recorded.</>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="limit-override-reason">Reason (min 10 characters)</Label>
          <Textarea id="limit-override-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-[70px]" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy || reason.trim().length < 10}
            onClick={async () => { if (pending && await doApprove(pending.app, reason.trim())) setPending(null); }}
          >
            {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Approve above limit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { approve, approving: busy, dialog };
}
