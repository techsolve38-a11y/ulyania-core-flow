import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: string;
  roleLabel: string;
}

const roleLabels: Record<string, string> = {
  admin: "Admin",
  back_office: "Back Office",
  field_officer: "Field Officer",
  user: "Client",
};

export const CURRENT_USER_KEY = ["current-user"] as const;

// Reads the signed-in user from the local session (no network call; ProtectedRoute
// already verified it with the server), then loads name and role once.
async function loadCurrentUser(): Promise<CurrentUser | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const authUser = session?.user;
  if (!authUser) return null;

  const [{ data: profile }, { data: roles }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("user_id", authUser.id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", authUser.id),
  ]);

  const name = profile?.full_name || authUser.user_metadata?.full_name || authUser.email || "User";
  const initials = name
    .split(" ")
    .map((n: string) => n[0])
    .filter(Boolean)
    .join("")
    .toUpperCase()
    .slice(0, 2);
  const role = roles?.[0]?.role ?? null;

  return {
    id: authUser.id,
    name,
    email: authUser.email || "",
    initials,
    role: role ?? "",
    roleLabel: role ? (roleLabels[role] || role) : "No role assigned",
  };
}

/**
 * The signed-in staff member. Loaded once and shared by every component;
 * AuthSync (in App) refreshes it when someone signs in or out.
 */
export function useCurrentUser() {
  const { data, isLoading } = useQuery({
    queryKey: CURRENT_USER_KEY,
    queryFn: loadCurrentUser,
    // Keep a found user for the session, but never hold on to "nobody signed in".
    staleTime: (q) => (q.state.data ? Infinity : 0),
    gcTime: Infinity,
    refetchInterval: (q) => (q.state.data ? false : 3000),
  });
  return { user: data ?? null, loading: isLoading };
}
