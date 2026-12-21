// Read-only club lookup used by player catalog filters, roster filters and
// registration import. The full Clubs feature (CRUD + membership) lives in
// ./clubGroups.functions.ts.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";

export interface ClubOption {
  id: string;
  name: string;
  organization_id: string;
  created_at: string;
}

export const listClubOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ClubOption[]> => {
    const org = await getCurrentOrganization(context);
    const { data, error } = await context.supabase
      .from("clubs")
      .select("id, name, organization_id, created_at")
      .eq("organization_id", org.id)
      .order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as ClubOption[];
  });
