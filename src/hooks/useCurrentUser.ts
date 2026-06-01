import { useEffect, useState } from "react";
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

export function useCurrentUser() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) {
        if (active) { setUser(null); setLoading(false); }
        return;
      }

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

      if (active) {
        setUser({
          id: authUser.id,
          name,
          email: authUser.email || "",
          initials,
          role: role ?? "",
          roleLabel: role ? (roleLabels[role] || role) : "No role assigned",
        });
        setLoading(false);
      }
    };

    load();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => load());
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  return { user, loading };
}
