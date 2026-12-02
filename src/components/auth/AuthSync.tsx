import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { CURRENT_USER_KEY } from "@/hooks/useCurrentUser";

/** One app-wide listener: on sign-out clear cached data; on sign-in reload the current user. */
export function AuthSync() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        queryClient.clear();
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED" || event === "INITIAL_SESSION") {
        queryClient.invalidateQueries({ queryKey: CURRENT_USER_KEY });
      }
    });
    return () => subscription.unsubscribe();
  }, [queryClient]);
  return null;
}
