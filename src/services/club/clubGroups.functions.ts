import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { serverError } from "@/lib/server-error";
import { duplicateName, mergePlayerIds } from "./enrollment-sources";
import {
  duplicateClubSchema,
  membershipSchema,
  clubIdSchema,
  clubInputSchema,
  replaceMembersSchema,
  searchListsSchema,
  updateClubSchema,
} from "./clubs.schema";
import type { Club, ClubSummary, PlayerSummary } from "./clubs.types";
import { z } from "zod";
import { playerInputSchema } from "@/services/player/players.schema";
import { insertPlayerRow, type Player } from "@/services/player/players.server";

const LIST_COLUMNS =
  "id, organization_id, name, description, logo_url, created_by, created_at, updated_at";
const PLAYER_COLUMNS =
  "id, name, rating, federation, club_id, player_type, avatar_slug, clubs!club_id(name)";

type PlayerRow = Omit<PlayerSummary, "club_name"> & { clubs: { name: string } | null };

function toPlayerSummary(row: unknown): PlayerSummary {
  const { clubs, ...rest } = row as PlayerRow;
  return { ...(rest as Omit<PlayerSummary, "club_name">), club_name: clubs?.name ?? null };
}

type ClubWriteContext = Parameters<typeof getCurrentOrganization>[0];

async function authorizeClubMembershipWrite(
  context: ClubWriteContext,
  clubId: string,
  playerIds: string[],
): Promise<void> {
  const org = await getCurrentOrganization(context);
  const [{ data: club, error: clubError }, { data: players, error: playersError }] =
    await Promise.all([
      context.supabase
        .from("clubs")
        .select("id, organization_id")
        .eq("id", clubId)
        .eq("organization_id", org.id)
        .maybeSingle(),
      context.supabase
        .from("players")
        .select("id")
        .eq("organization_id", org.id)
        .in("id", playerIds),
    ]);

  if (clubError) throw new Error(clubError.message);
  if (playersError) throw new Error(playersError.message);
  if (!club) throw serverError("You don't have permission to manage this club.", 403);
  if ((players ?? []).length !== playerIds.length) {
    throw serverError("One or more selected players are not available in this organization.", 400);
  }
}

function throwClubMembershipDatabaseError(
  operation: "add" | "remove",
  error: { code?: string; message: string; details?: string; hint?: string },
): never {
  console.error("[club-membership-write]", {
    operation,
    table: "club_members",
    code: error.code ?? null,
    message: error.message,
    details: error.details ?? null,
    hint: error.hint ?? null,
  });
  if (error.code === "42501" || /row-level security|permission denied/i.test(error.message)) {
    throw serverError("You don't have permission to manage players in this club.", 403);
  }
  throw new Error(error.message);
}

export const listClubs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => searchListsSchema.parse(data))
  .handler(async ({ data, context }): Promise<ClubSummary[]> => {
    const org = await getCurrentOrganization(context);
    let q = context.supabase
      .from("clubs")
      .select(`${LIST_COLUMNS}, club_members(count)`)
      .eq("organization_id", org.id)
      .order("name", { ascending: true });
    const search = data?.search?.trim();
    if (search) q = q.ilike("name", `%${search}%`);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return (rows ?? []).map((row) => {
      const { club_members, ...rest } = row as Club & {
        club_members: { count: number }[] | null;
      };
      return {
        ...(rest as Club),
        player_count: club_members?.[0]?.count ?? 0,
      };
    });
  });

export const getClub = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => clubIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<ClubSummary> => {
    const { data: row, error } = await context.supabase
      .from("clubs")
      .select(`${LIST_COLUMNS}, club_members(count)`)
      .eq("id", data.id)
      .single();
    if (error) throw new Error(error.message);
    const { club_members, ...rest } = row as Club & {
      club_members: { count: number }[] | null;
    };
    return { ...(rest as Club), player_count: club_members?.[0]?.count ?? 0 };
  });

export const createClub = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => clubInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<Club> => {
    const org = await getCurrentOrganization(context);
    const { data: row, error } = await context.supabase
      .from("clubs")
      .insert({
        organization_id: org.id,
        name: data.name,
        description: data.description ?? null,
        logo_url: data.logo_url ?? null,
        created_by: context.userId,
      })
      .select(LIST_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row as Club;
  });

export const updateClub = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateClubSchema.parse(data))
  .handler(async ({ data, context }): Promise<Club> => {
    const { data: row, error } = await context.supabase
      .from("clubs")
      .update(data.patch)
      .eq("id", data.id)
      .select(LIST_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row as Club;
  });

export const deleteClub = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => clubIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    // club_members rows cascade with the list (migration 0013).
    const { error } = await context.supabase.from("clubs").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const duplicateClub = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => duplicateClubSchema.parse(data))
  .handler(async ({ data, context }): Promise<Club> => {
    const org = await getCurrentOrganization(context);
    const { data: source, error: srcError } = await context.supabase
      .from("clubs")
      .select(LIST_COLUMNS)
      .eq("id", data.id)
      .single();
    if (srcError) throw new Error(srcError.message);
    const original = source as Club;

    const { data: existing, error: existingError } = await context.supabase
      .from("clubs")
      .select("name")
      .eq("organization_id", org.id);
    if (existingError) throw new Error(existingError.message);

    const name =
      data.name ??
      duplicateName(
        original.name,
        (existing ?? []).map((r) => r.name as string),
      );

    const { data: created, error: createError } = await context.supabase
      .from("clubs")
      .insert({
        organization_id: org.id,
        name,
        description: original.description,
        logo_url: original.logo_url,
        created_by: context.userId,
      })
      .select(LIST_COLUMNS)
      .single();
    if (createError) throw new Error(createError.message);
    const copy = created as Club;

    const { data: members, error: membersError } = await context.supabase
      .from("club_members")
      .select("player_id")
      .eq("club_id", data.id);
    if (membersError) throw new Error(membersError.message);

    const ids = mergePlayerIds((members ?? []).map((m) => m.player_id as string));
    if (ids.length > 0) {
      const { error: copyError } = await context.supabase
        .from("club_members")
        .insert(ids.map((player_id) => ({ club_id: copy.id, player_id })));
      if (copyError) throw new Error(copyError.message);
    }
    return copy;
  });

export const listClubMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => clubIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayerSummary[]> => {
    const { data: rows, error } = await context.supabase
      .from("club_members")
      .select(`player_id, players!inner(${PLAYER_COLUMNS})`)
      .eq("club_id", data.id);
    if (error) throw new Error(error.message);
    return (rows ?? [])
      .map((r) => toPlayerSummary((r as { players: unknown }).players))
      .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
  });

const clubPlayerSchema = z.object({ club_id: z.guid(), player: playerInputSchema });

/**
 * Creates a player and records club membership in a single request.
 *
 * Same database effect as createPlayer + addPlayersToList — the club is
 * authorized first, the membership row is a plain insert because the player id
 * was generated in this same request — but without the second round trip.
 */
export const createPlayerForClub = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => clubPlayerSchema.parse(data))
  .handler(async ({ data, context }): Promise<Player> => {
    const [org] = await Promise.all([
      getCurrentOrganization(context),
      authorizeClubMembershipWrite(context, data.club_id, []),
    ]);
    const player = await insertPlayerRow(context.supabase, org.id, {
      ...data.player,
      club_id: data.player.club_id ?? data.club_id,
    });
    const { error } = await context.supabase
      .from("club_members")
      .insert({ club_id: data.club_id, player_id: player.id });
    if (error) throwClubMembershipDatabaseError("add", error);
    return player;
  });

export const addPlayersToList = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => membershipSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ added: number }> => {
    const ids = mergePlayerIds(data.player_ids);
    await authorizeClubMembershipWrite(context, data.club_id, ids);
    // club_members has INSERT/SELECT/DELETE policies only; an upsert emits
    // ON CONFLICT, which RLS evaluates against a (non-existent) UPDATE policy
    // and rejects. Filter out current members and plain-insert the rest.
    const { data: existing, error: existingError } = await context.supabase
      .from("club_members")
      .select("player_id")
      .eq("club_id", data.club_id)
      .in("player_id", ids);
    if (existingError) throwClubMembershipDatabaseError("add", existingError);

    const already = new Set((existing ?? []).map((r) => r.player_id as string));
    const missing = ids.filter((playerId) => !already.has(playerId));
    if (missing.length === 0) return { added: 0 };

    const { error } = await context.supabase
      .from("club_members")
      .insert(missing.map((player_id) => ({ club_id: data.club_id, player_id })));
    if (error) throwClubMembershipDatabaseError("add", error);
    return { added: missing.length };
  });

export const removePlayersFromList = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => membershipSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ removed: number }> => {
    const ids = mergePlayerIds(data.player_ids);
    await authorizeClubMembershipWrite(context, data.club_id, ids);
    const { error, count } = await context.supabase
      .from("club_members")
      .delete({ count: "exact" })
      .eq("club_id", data.club_id)
      .in("player_id", ids);
    if (error) throwClubMembershipDatabaseError("remove", error);
    if ((count ?? 0) !== ids.length) {
      throw new Error("One or more selected players were not members of this club.");
    }
    return { removed: count ?? 0 };
  });

export const replaceListMembers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => replaceMembersSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ total: number }> => {
    const ids = mergePlayerIds(data.player_ids);
    const { error: deleteError } = await context.supabase
      .from("club_members")
      .delete()
      .eq("club_id", data.club_id);
    if (deleteError) throw new Error(deleteError.message);
    if (ids.length > 0) {
      const { error } = await context.supabase
        .from("club_members")
        .insert(ids.map((player_id) => ({ club_id: data.club_id, player_id })));
      if (error) throw new Error(error.message);
    }
    return { total: ids.length };
  });
