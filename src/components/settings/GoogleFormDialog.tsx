import { useEffect, useState } from "react";
import { Copy, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { googleFormScript } from "@/lib/googleFormScript";

const ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-form-application`;

export function GoogleFormDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);

  const load = async (rotate = false) => {
    setLoading(true);
    const { data, error } = await supabase.rpc("admin_google_form_token", { _rotate: rotate });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    setToken(data as string);
    if (rotate) toast.success("New key made. Paste the new script into your form — the old one has stopped working.");
  };

  useEffect(() => { if (open && !token) load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const script = token ? googleFormScript(ENDPOINT, token) : "";
  const copy = async () => {
    try { await navigator.clipboard.writeText(script); toast.success("Script copied"); }
    catch { toast.error("Couldn't copy. Select the text and copy it by hand."); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl grid-cols-[minmax(0,1fr)] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Connect a Google Form</DialogTitle>
          <DialogDescription>
            Each answer to your salary-loan form becomes a Salary Loan in Review Applications, waiting for approval.
          </DialogDescription>
        </DialogHeader>

        <ol className="list-decimal pl-5 space-y-2 text-sm">
          <li>Open the form in Google Forms, click the <b>⋮</b> menu (top right) and choose <b>Apps Script</b>.</li>
          <li>Delete what's in the editor, paste the script below and press <b>Save</b>.</li>
          <li>In the function list at the top choose <b>setup</b>, press <b>Run</b> and allow the permissions Google asks for.</li>
          <li>Send a test response. It shows up in Review Applications within a few seconds.</li>
        </ol>

        <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
          <p className="font-medium text-sm">What the form should ask</p>
          <p>The app reads questions by their wording. Needed: <b>full name</b>, <b>phone number</b>, <b>loan amount</b>.
            Recommended: <b>national ID number</b>, <b>employer</b>, <b>net salary</b>, <b>email</b>, <b>residence</b>,
            <b> purpose</b>, and file uploads for the payslip and ID. Questions about next of kin, referees or the
            employer's contacts are kept with the application but not mixed up with the applicant's own details.</p>
          <p>Returning clients are matched by ID number, then phone. New people get a client record automatically.
            Every application still needs staff approval, and the loan limit, blocked status and unpaid loans are checked then.</p>
        </div>

        {loading && !token ? (
          <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>
        ) : token ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2 justify-between items-center">
              <p className="text-sm font-medium">Script for your form</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setConfirmRotate(true)} disabled={loading}>
                  <RefreshCw className="w-4 h-4 mr-1" /> New key
                </Button>
                <Button size="sm" onClick={copy}><Copy className="w-4 h-4 mr-1" /> Copy script</Button>
              </div>
            </div>
            <pre className="text-[11px] leading-snug bg-muted rounded-md p-3 max-h-64 overflow-auto whitespace-pre">{script}</pre>
            <p className="text-xs text-muted-foreground">
              The script holds a private key. Anyone with it can send applications, so don't share it.
              If it leaks, press <b>New key</b> and paste the new script into the form.
            </p>
          </div>
        ) : null}

        <AlertDialog open={confirmRotate} onOpenChange={setConfirmRotate}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Make a new key?</AlertDialogTitle>
              <AlertDialogDescription>
                The form stops sending applications until you paste the new script into it.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => load(true)}>Make new key</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
