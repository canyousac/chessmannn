/**
 * Server-only player write helpers.
 *
 * The canonical INSERT lives here so that every creation path (organization
 * roster, tournament roster, club roster) performs exactly the same database
 * work — one INSERT ... RETURNING, no follow-up SELECT — while the composite
 * flows (create + enroll, create + club membership) stay a single request
 * instead of two sequential server-function round trips.
 */
import type { PlayerType } from "@/integrations/supabase/types";
import { uniqueAvatarSlug } from "@/lib/avatars/player-avatar";
import type { PlayerInput } from "./players.schema";
import { FEDERATION_IDS } from "@/lib/registration/federationIds";

export interface Player {
  id: string;
  organization_id: string;
  name: string;
  rating: number;
  gender: string | null;
  dob: string | null;
  phone: string | null;
  email: string | null;
  federation: string | null;
  club_id: string | null;
  club_name?: string | null;
  player_type: PlayerType;
  external_id: string | null;
  fide_id?: string | null;
  aicf_id?: string | null;
  ksca_id?: string | null;
  avatar_slug?: string | null;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
}

/** Postgres "column does not exist" — the avatar migration is not applied yet. */
const UNDEFINED_COLUMN = "42703";

/**
 * Inserts one player and returns the stored row from the INSERT itself.
 * `organizationId` is resolved by the caller through the shared (request
 * cached) organization lookup, so this helper adds no extra reads.
 */
export async function insertPlayerRow(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  organizationId: string,
  input: PlayerInput,
): Promise<Player> {
  const insert = (values: Record<string, unknown>) =>
    supabase.from("players").insert(values).select("*").single();
  // Every new player is assigned one avatar from the mirrored pool, unique
  // within the organization so no two players in the same tournament or event
  // share a picture. The id is generated here so the stored slug matches what
  // every surface renders.
  const id = crypto.randomUUID();
  const used = await usedAvatarSlugs(supabase, organizationId);
  const values = {
    ...input,
    id,
    organization_id: organizationId,
    avatar_slug: uniqueAvatarSlug(used, id),
  };
  let { data: row, error } = await insert(values);
  if (error && [UNDEFINED_COLUMN, "PGRST204"].includes(error.code)) {
    // Pre-migration databases still support players with no new identifiers.
    // Never silently drop nonempty identifiers.
    const rest: Record<string, unknown> = { ...values };
    delete rest.avatar_slug;
    for (const key of FEDERATION_IDS) if (!rest[key]) delete rest[key];
    ({ data: row, error } = await insert(rest));
  }
  if (
    error &&
    ["42703", "PGRST204"].includes(error.code) &&
    FEDERATION_IDS.some((key) => input[key])
  ) {
    throw new Error(
      "Federation IDs require the pending database migration. No player was created.",
    );
  }
  if (error) throw new Error(error.message);
  return row as Player;
}

/** Slugs already taken by players in the organization. Best-effort: a failed
 * read (or a database without the column) yields an empty set, and the draw
 * falls back to the plain seeded assignment. */
export async function usedAvatarSlugs(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  organizationId: string,
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("players")
    .select("avatar_slug")
    .eq("organization_id", organizationId)
    .not("avatar_slug", "is", null);
  if (error) return new Set();
  return new Set(
    ((data ?? []) as { avatar_slug: string | null }[]).flatMap((r) =>
      r.avatar_slug ? [r.avatar_slug] : [],
    ),
  );
}

/** Thrown when a FIDE ID already belongs to another player in the organization. */
export class ExternalIdConflictError extends Error {
  constructor(id: string, otherName: string) {
    super(
      `FIDE ID ${id} already belongs to ${otherName}. Edit that player instead of reusing the ID.`,
    );
    this.name = "ExternalIdConflictError";
  }
}

/**
 * Server-side guard: one FIDE ID per player within an organization. Never
 * merges or reassigns; the caller must resolve the conflict explicitly.
 */
export async function assertFideIdAvailable(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  organizationId: string,
  playerType: string | null | undefined,
  externalId: string | null | undefined,
  excludePlayerId?: string,
): Promise<void> {
  const id = externalId?.trim();
  if (playerType !== "fide" || !id) return;
  let q = supabase
    .from("players")
    .select("id, name")
    .eq("organization_id", organizationId)
    .eq("player_type", "fide")
    .eq("external_id", id)
    .limit(1);
  if (excludePlayerId) q = q.neq("id", excludePlayerId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const other = (data ?? [])[0] as { id: string; name: string } | undefined;
  if (other) throw new ExternalIdConflictError(id, other.name);
}
