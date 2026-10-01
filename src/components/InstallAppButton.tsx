import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { canPromptInstall, isStandalone, promptInstall, subscribeInstall } from "@/lib/installPrompt";

export function InstallAppButton({ compact = false, className }: { compact?: boolean; className?: string }) {
  const [, force] = useState(0);
  const [help, setHelp] = useState(false);
  useEffect(() => { const u = subscribeInstall(() => force((n) => n + 1)); return () => { u(); }; }, []);

  if (isStandalone()) return null;

  const onClick = async () => {
    if (canPromptInstall()) await promptInstall();
    else setHelp(true);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={compact ? "icon" : "default"}
        className={className}
        onClick={onClick}
        title="Download App"
      >
        <Download className="w-4 h-4" />
        {!compact && <span>Download App</span>}
      </Button>
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Install Ulyania on your phone</DialogTitle>
            <DialogDescription>Follow these steps to add the app to your home screen.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <p className="font-medium">Android (Chrome)</p>
              <p className="text-muted-foreground">Tap the ⋮ menu at the top right, then "Install app" or "Add to Home screen".</p>
            </div>
            <div>
              <p className="font-medium">iPhone (Safari)</p>
              <p className="text-muted-foreground">Tap the Share button, then "Add to Home Screen".</p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
