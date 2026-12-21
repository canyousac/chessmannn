import type { SupabaseClient } from "@supabase/supabase-js";

export interface ArbiterIdentity {
  id: string;
  organization_id: string;
  auth_user_id: string | null;
  status: "active" | "suspended";
  retired_at: string | null;
  created_at: string;
  updated_at: string;
  must_change_password: boolean;
}

export function isIdentityMigrationMissing(error: { code?: string } | null): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
}

/** RLS-bound RPC returns only the caller's links; never cache account associations. */
export async function loadMyArbiterIdentities(
  supabase: SupabaseClient,
): Promise<ArbiterIdentity[] | null> {
  const { data, error } = await supabase.rpc("academy_my_arbiter_records");
  if (isIdentityMigrationMissing(error)) return null;
  if (error) throw new Error("Could not verify current Arbiter account associations.");
  return (data ?? []) as ArbiterIdentity[];
}

export async function ownArbiterRecordIds(
  supabase: SupabaseClient,
  userId: string,
): Promise<string[]> {
  const records = await loadMyArbiterIdentities(supabase);
  if (records === null) return [userId];
  return records.filter((r) => r.status === "active" && !r.retired_at).map((r) => r.id);
}

export async function removeAcademyArbiter(
  supabase: SupabaseClient,
  organizationId: string,
  recordId: string,
) {
  const { data, error } = await supabase.rpc("academy_retire_arbiter_record", {
    _org_id: organizationId,
    _record_id: recordId,
  });
  if (error)
    throw new Error(
      isIdentityMigrationMissing(error)
        ? "Permanent academy removal requires the reviewed Arbiter identity migration. Use Remove Arbiter instead."
        : "Could not permanently remove this academy Arbiter record.",
    );
  return data as { userId: string; email: string | null };
}
