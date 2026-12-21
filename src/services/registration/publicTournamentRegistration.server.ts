// Server-only: resolves a tournament slug to the public token of its live
// registration form, so the shared link can be `/t/{slug}/register`.
//
// Closed forms stay reachable (the token page shows "Registration is closed"),
// which anon RLS does not expose, so this reads with the privileged client and
// returns nothing but the token that the old token link already made public.
// Drafts never resolve.

export async function resolveTournamentFormToken(slug: string): Promise<string | null> {
  const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = getSupabaseAdmin();
  const { data: tournament } = await admin
    .from("tournaments")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  const tournamentId = (tournament as { id?: string } | null)?.id;
  if (!tournamentId) return null;
  const { data: forms } = await admin
    .from("registration_forms")
    .select("public_token, status, created_at")
    .eq("tournament_id", tournamentId)
    .in("status", ["published", "closed"])
    .order("created_at", { ascending: false });
  const rows = (forms ?? []) as Array<{ public_token: string | null; status: string }>;
  const live = rows.find((row) => row.status === "published") ?? rows[0];
  return live?.public_token ?? null;
}
