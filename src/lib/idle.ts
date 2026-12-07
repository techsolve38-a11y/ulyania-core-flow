import { supabase } from "@/integrations/supabase/client";

/** Signed-in staff are signed out after this long without touching the app (any tab). */
export const IDLE_MINUTES = 3;
export const IDLE_MS = IDLE_MINUTES * 60_000;
export const WARN_BEFORE_MS = 30_000;

const KEY = "ulyania:last-activity";
const NOTICE = "ulyania:idle-signed-out";

export function markActive(at = Date.now()) {
  try { localStorage.setItem(KEY, String(at)); } catch { /* storage blocked */ }
}

/** Last activity across all tabs, or null if never recorded on this device. */
export function lastActive(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch { return null; }
}

export function idleFor(): number {
  const last = lastActive();
  return last === null ? 0 : Date.now() - last;
}

let signingOut = false;
/** Record the automatic sign-out for the activity log, then sign out this device. */
export async function idleSignOut() {
  if (signingOut) return;
  signingOut = true;
  try {
    await Promise.race([
      supabase.rpc("log_idle_sign_out", { _minutes: IDLE_MINUTES }),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  } catch { /* still sign out */ }
  try { sessionStorage.setItem(NOTICE, "1"); } catch { /* ignore */ }
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  signingOut = false;
  window.location.assign("/auth");
}

/** True on the sign-in page right after an automatic sign-out. */
export function hasIdleNotice(): boolean {
  try { return sessionStorage.getItem(NOTICE) === "1"; } catch { return false; }
}
export function clearIdleNotice() {
  try { sessionStorage.removeItem(NOTICE); } catch { /* ignore */ }
}
