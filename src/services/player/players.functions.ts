import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { playerImportRowSchema, playerInputSchema } from "./players.schema";
import { FEDERATION_IDS } from "@/lib/registration/federationIds";
import { deletionBlockedMessage, type PlayerReferenceCounts } from "./player-references";
import { clubKey, distinctClubNames } from "@/lib/csv/players-csv";
import { avatarSlugForPlayerId, uniqueAvatarSlug } from "@/lib/avatars/player-avatar";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import {
  assertFideIdAvailable,
  insertPlayerRow,
  usedAvatarSlugs,
  type Player,
} from "./players.server";

export type { Player };

const CORE_COLUMNS =
  "id, organization_id, name, rating, gender, dob, phone, email, federation, club_id, " +
  "player_type, external_id, created_at, updated_at, clubs!club_id(name)";
const ID_COLUMNS = `${CORE_COLUMNS}, fide_id, aicf_id, ksca_id`;
const BASE_COLUMNS = `${CORE_COLUMNS}, avatar_slug`;
const COLUMNS_WITH_ARCHIVE = `${BASE_COLUMNS}, archived_at`;

/** Postgres "column does not exist" — the archive migration is not applied yet. */
const UNDEFINED_COLUMN = "42703";

function mapPlayer(row: unknown): Player {
  const { clubs, ...rest } = row as Record<string, unknown> & { clubs: { name: string } | null };
  return { ...(rest as unknown as Player), club_name: clubs?.name ?? null };
}

/**
 * Persists the avatar assignment for players that do not have one yet (rows
 * created before the avatar field existed) and re-assigns duplicated slugs so
 * no two players in the organization share a picture. The earliest player
 * (by created_at) keeps the duplicated slug; later ones draw a free pool
 * entry. Best-effort: a failure (or a database without the column) leaves the
 * derived avatar in place for display.
 */
async function backfillAvatars(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  players: Player[],
): Promise<void> {
  // listPlayers orders by rating/name; process duplicates oldest-first so the
  // earliest-created player keeps the shared slug.
  const byAge = [...players].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const used = new Set<string>();
  const fixes: { player: Player; slug: string }[] = [];
  for (const player of byAge) {
    if (player.avatar_slug == null) {
      const slug = uniqueAvatarSlug(used, player.id) ?? avatarSlugForPlayerId(player.id);
      if (!slug) continue;
      used.add(slug);
      fixes.push({ player, slug });
    } else if (used.has(player.avatar_slug)) {
      const slug = uniqueAvatarSlug(used, player.id);
      if (!slug) continue;
      used.add(slug);
      fixes.push({ player, slug });
    } else {
      used.add(player.avatar_slug);
    }
  }
  if (fixes.length === 0) return;
  await Promise.all(
    fixes.map(async ({ player, slug }) => {
      const { error } = await supabase
        .from("players")
        .update({ avatar_slug: slug })
        .eq("id", player.id);
      // The derived slug is what the UI renders either way, so a failed write
      // never hides the avatar — but it must not stay invisible in the logs.
      if (error) console.warn(`avatar backfill failed for player ${player.id}: ${error.message}`);
      player.avatar_slug = slug;
    }),
  );
}

const listSchema = z
  .object({
    search: z.string().optional(),
    clubId: z.guid().nullable().optional(),
    includeArchived: z.boolean().optional(),
  })
  .optional();

export const listPlayers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => listSchema.parse(data))
  .handler(async ({ data, context }): Promise<Player[]> => {
    const org = await getCurrentOrganization(context);
    const run = async (columns: string, filterArchived: boolean) => {
      let q = context.supabase
        .from("players")
        .select(columns)
        .eq("organization_id", org.id)
        .order("rating", { ascending: false })
        .order("name", { ascending: true });
      const search = data?.search?.trim();
      if (search) q = q.ilike("name", `%${search}%`);
      if (data?.clubId) q = q.eq("club_id", data.clubId);
      if (filterArchived) q = q.is("archived_at", null);
      return q;
    };

    let { data: rows, error } = await run(
      `${ID_COLUMNS}, avatar_slug, archived_at`,
      !data?.includeArchived,
    );
    if (error && (error as { code?: string }).code === UNDEFINED_COLUMN) {
      ({ data: rows, error } = await run(COLUMNS_WITH_ARCHIVE, !data?.includeArchived));
    }
    if (error && (error as { code?: string }).code === UNDEFINED_COLUMN) {
      // Archive migration not applied yet — degrade gracefully.
      ({ data: rows, error } = await run(BASE_COLUMNS, false));
    }
    if (error && (error as { code?: string }).code === UNDEFINED_COLUMN) {
      // Avatar migration not applied yet — degrade gracefully.
      ({ data: rows, error } = await run(CORE_COLUMNS, false));
    }
    if (error) throw new Error(error.message);
    const players = (rows ?? []).map(mapPlayer);
    await backfillAvatars(context.supabase, players);
    return players;
  });

const idSchema = z.object({ id: z.guid() });

export const getPlayer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => idSchema.parse(data))
  .handler(async ({ data, context }): Promise<Player> => {
    const read = (columns: string) =>
      context.supabase.from("players").select(columns).eq("id", data.id).single();
    let { data: row, error } = await read(`${ID_COLUMNS}, avatar_slug`);
    if (error && (error as { code?: string }).code === UNDEFINED_COLUMN) {
      ({ data: row, error } = await read(BASE_COLUMNS));
    }
    if (error && (error as { code?: string }).code === UNDEFINED_COLUMN) {
      ({ data: row, error } = await read(CORE_COLUMNS));
    }
    if (error) throw new Error(error.message);
    const player = mapPlayer(row);
    await backfillAvatars(context.supabase, [player]);
    return player;
  });

export const createPlayer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => playerInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<Player> => {
    const org = await getCurrentOrganization(context);
    await assertFideIdAvailable(context.supabase, org.id, data.player_type, data.external_id);
    return insertPlayerRow(context.supabase, org.id, data);
  });

const tournamentPlayerSchema = z.object({
  tournament_id: z.guid(),
  player: playerInputSchema,
});

/**
 * Creates a player and puts them on one tournament roster in a single request.
 *
 * Identical database effect to createPlayer + enrollPlayers, but the caller
 * pays for one authenticated round trip and one authorization pass instead of
 * two. The roster row is a plain insert: the player id was generated in this
 * same request, so it cannot already be enrolled.
 */
export const createPlayerForTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentPlayerSchema.parse(data))
  .handler(async ({ data, context }): Promise<Player> => {
    const [org] = await Promise.all([
      getCurrentOrganization(context),
      authorizeTournamentOperation(context, data.tournament_id, "players.enroll"),
    ]);
    await assertFideIdAvailable(
      context.supabase,
      org.id,
      data.player.player_type,
      data.player.external_id,
    );
    const player = await insertPlayerRow(context.supabase, org.id, data.player);
    const { error } = await context.supabase
      .from("tournament_players")
      .insert({ tournament_id: data.tournament_id, player_id: player.id });
    if (error) throw new Error(error.message);
    return player;
  });

const updateSchema = z.object({ id: z.guid(), patch: playerInputSchema.partial() });

export const updatePlayer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateSchema.parse(data))
  .handler(async ({ data, context }): Promise<Player> => {
    const update = (patch: Record<string, unknown>) =>
      context.supabase.from("players").update(patch).eq("id", data.id).select("*").single();
    if (data.patch.external_id !== undefined || data.patch.player_type !== undefined) {
      const { data: current, error: readError } = await context.supabase
        .from("players")
        .select("organization_id, player_type, external_id")
        .eq("id", data.id)
        .single();
      if (readError) throw new Error(readError.message);
      const cur = current as {
        organization_id: string;
        player_type: string;
        external_id: string | null;
      };
      await assertFideIdAvailable(
        context.supabase,
        cur.organization_id,
        data.patch.player_type ?? cur.player_type,
        data.patch.external_id !== undefined ? data.patch.external_id : cur.external_id,
        data.id,
      );
    }
    let { data: row, error } = await update(data.patch);
    if (error && [UNDEFINED_COLUMN, "PGRST204"].includes(error.code)) {
      if (FEDERATION_IDS.some((key) => data.patch[key])) {
        throw new Error(
          "Federation IDs require the pending database migration. No player was changed.",
        );
      }
      const rest: Record<string, unknown> = { ...data.patch };
      delete rest.avatar_slug;
      for (const key of FEDERATION_IDS) delete rest[key];
      ({ data: row, error } = await update(rest));
    }
    if (error) throw new Error(error.message);
    return row as Player;
  });

async function countPlayerReferences(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  playerId: string,
): Promise<PlayerReferenceCounts> {
  const [pairings, enrollments, roundStates] = await Promise.all([
    supabase
      .from("pairings")
      .select("id", { count: "exact", head: true })
      .or(`white_player_id.eq.${playerId},black_player_id.eq.${playerId}`),
    supabase
      .from("tournament_players")
      .select("id", { count: "exact", head: true })
      .eq("player_id", playerId),
    supabase
      .from("player_round_state")
      .select("id", { count: "exact", head: true })
      .eq("player_id", playerId),
  ]);
  for (const r of [pairings, enrollments, roundStates]) {
    if (r.error) throw new Error(r.error.message);
  }
  return {
    pairings: pairings.count ?? 0,
    enrollments: enrollments.count ?? 0,
    roundStates: roundStates.count ?? 0,
  };
}

/**
 * Hard-deletes a player only when no tournament history references them.
 * Otherwise the caller is told to archive instead — history is never
 * cascade-deleted.
 */
export const deletePlayer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => idSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: player, error: pErr } = await context.supabase
      .from("players")
      .select("id, name")
      .eq("id", data.id)
      .single();
    if (pErr) throw new Error(pErr.message);

    const counts = await countPlayerReferences(context.supabase, data.id);
    const blocked = deletionBlockedMessage((player as { name: string }).name, counts);
    if (blocked) throw new Error(blocked);

    const { error } = await context.supabase.from("players").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

/** Reference counts for a player, used by the UI to pick delete vs. archive. */
export const getPlayerReferences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => idSchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayerReferenceCounts> =>
    countPlayerReferences(context.supabase, data.id),
  );

const archiveSchema = z.object({ id: z.guid(), archived: z.boolean() });

export const setPlayerArchived = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => archiveSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("players")
      .update({ archived_at: data.archived ? new Date().toISOString() : null })
      .eq("id", data.id);
    if (error) {
      if ((error as { code?: string }).code === UNDEFINED_COLUMN) {
        throw new Error(
          "Player archiving requires the pending database migration (players.archived_at).",
        );
      }
      throw new Error(error.message);
    }
    return { ok: true as const, archived: data.archived };
  });

const bulkSchema = z.object({ rows: z.array(playerImportRowSchema).min(1).max(1000) });

/**
 * Bulk create used by the CSV importer. Club names are resolved against
 * existing organization clubs (case-insensitive) and created on demand.
 */
export const bulkCreatePlayers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => bulkSchema.parse(data))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ inserted: number; ids: string[]; clubsCreated: number }> => {
      const org = await getCurrentOrganization(context);

      const { data: existingClubs, error: clubsErr } = await context.supabase
        .from("clubs")
        .select("id, name")
        .eq("organization_id", org.id);
      if (clubsErr) throw new Error(clubsErr.message);

      const byKey = new Map<string, string>();
      for (const c of (existingClubs ?? []) as { id: string; name: string }[]) {
        byKey.set(clubKey(c.name), c.id);
      }

      const missing = distinctClubNames(data.rows).filter((n) => !byKey.has(clubKey(n)));
      if (missing.length > 0) {
        const { data: created, error: createErr } = await context.supabase
          .from("clubs")
          .insert(
            missing.map((name) => ({
              name,
              organization_id: org.id,
              owner_id: context.userId,
            })),
          )
          .select("id, name");
        if (createErr) throw new Error(createErr.message);
        for (const c of (created ?? []) as { id: string; name: string }[]) {
          byKey.set(clubKey(c.name), c.id);
        }
      }

      const usedSlugs = await usedAvatarSlugs(context.supabase, org.id);
      const insert = data.rows.map((row) => {
        const { club_name, ...rest } = row;
        const resolved = club_name ? (byKey.get(clubKey(club_name)) ?? null) : null;
        const id = crypto.randomUUID();
        // Unique within the organization: no two imported players share a picture.
        const slug = uniqueAvatarSlug(usedSlugs, id);
        if (slug) usedSlugs.add(slug);
        return {
          ...rest,
          id,
          avatar_slug: slug,
          club_id: rest.club_id ?? resolved,
          organization_id: org.id,
        };
      });

      const {
        data: rows,
        error,
        count,
      } = await context.supabase.from("players").insert(insert, { count: "exact" }).select("id");
      if (error) throw new Error(error.message);
      return {
        inserted: count ?? insert.length,
        ids: ((rows ?? []) as { id: string }[]).map((r) => r.id),
        clubsCreated: missing.length,
      };
    },
  );
