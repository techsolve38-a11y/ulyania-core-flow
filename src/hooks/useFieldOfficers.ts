import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface OfficerOption {
  id: string;
  name: string;
  role: string;
}

/** Staff who can be assigned to clients. Cached for 5 minutes and shared across pages. */
export function useFieldOfficers(enabled: boolean) {
  const { data } = useQuery({
    queryKey: ["field-officers"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("manage-users", {
        body: { action: "list_field_officers" },
      });
      if (error) throw error;
      return (data?.users || []) as OfficerOption[];
    },
  });
  return data ?? [];
}
