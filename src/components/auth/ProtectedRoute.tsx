import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import type { Session } from "@supabase/supabase-js";
import { IdleSignOut } from "@/components/auth/IdleSignOut";
import { IDLE_MS, idleFor, idleSignOut } from "@/lib/idle";

const CHECK_TIMEOUT_MS = 10_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);
}

/** Remove this app's saved login from the browser (used when it is corrupted or stuck). */
function clearSavedLogin() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith("sb-") && k.includes("auth-token")) localStorage.removeItem(k);
    }
  } catch { /* storage blocked */ }
}

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [stuck, setStuck] = useState(false);

  const check = useCallback(async () => {
    setStuck(false);
    try {
      const { data: { session } } = await withTimeout(supabase.auth.getSession(), CHECK_TIMEOUT_MS);
      if (!session) { setSession(null); return; }
      // Left signed in but untouched (tab closed, phone asleep): sign out instead of resuming.
      if (idleFor() >= IDLE_MS) { await idleSignOut(); return; }
      const { data, error } = await withTimeout(supabase.auth.getUser(), CHECK_TIMEOUT_MS);
      if (error || !data.user) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
        setSession(null);
        return;
      }
      setSession(session);
    } catch {
      // Session check never finished (network, or the browser's saved login is stuck).
      setStuck(true);
    }
  }, []);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (s) setStuck(false);
    });
    check();
    return () => subscription.unsubscribe();
  }, [check]);

  if (session === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        {stuck ? (
          <div className="max-w-sm text-center space-y-4">
            <p className="font-medium">Signing in is taking too long</p>
            <p className="text-sm text-muted-foreground">
              Check your internet connection and try again. If it keeps happening, sign out and sign in again.
            </p>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              <Button onClick={check}>Try again</Button>
              <Button
                variant="outline"
                onClick={() => {
                  clearSavedLogin();
                  window.location.assign("/auth");
                }}
              >
                Sign out and start fresh
              </Button>
            </div>
          </div>
        ) : (
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        )}
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/auth" replace />;
  }

  return <>{children}<IdleSignOut /></>;
}
