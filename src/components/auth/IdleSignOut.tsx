import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { IDLE_MINUTES, IDLE_MS, WARN_BEFORE_MS, idleFor, idleSignOut, markActive } from "@/lib/idle";

const EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

/** Signs the user out after IDLE_MINUTES without activity, with a 30-second warning. */
export function IdleSignOut() {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastWrite = useRef(0);

  useEffect(() => {
    const check = () => {
      const idle = idleFor();
      if (idle >= IDLE_MS) { idleSignOut(); return; }
      const left = IDLE_MS - idle;
      setSecondsLeft(left <= WARN_BEFORE_MS ? Math.ceil(left / 1000) : null);
    };

    const onActivity = () => {
      // Coming back to a tab after a long time: sign out first, don't count the return as activity.
      if (idleFor() >= IDLE_MS) { idleSignOut(); return; }
      const now = Date.now();
      if (now - lastWrite.current > 2000) { lastWrite.current = now; markActive(now); }
    };
    const onVisible = () => { if (document.visibilityState === "visible") check(); };

    if (idleFor() === 0) markActive(); // first time on this device
    check();
    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 1000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity, { capture: true }));
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
      window.clearInterval(timer);
    };
  }, []);

  return (
    <AlertDialog open={secondsLeft !== null}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Still there?</AlertDialogTitle>
          <AlertDialogDescription>
            For security you'll be signed out in {secondsLeft ?? 0} second{secondsLeft === 1 ? "" : "s"} because
            there's been no activity for {IDLE_MINUTES} minutes.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onClick={() => idleSignOut()}>Sign out now</Button>
          <Button onClick={() => { markActive(); setSecondsLeft(null); }}>Stay signed in</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
