import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { searchPlayersPageSchema } from "./clubs.schema";
import type { PagedPlayers, PlayerSummary } from "./clubs.types";
import type { ClubCandidate } from "./club-enrollment";
import { serverError } from "@/lib/server-error";

const PLAYER_COLUMNS =
  "id, name, rating, federation, club_id, player_type, avatar_slug, clubs!club_id(name)";

type PlayerRow = Omit<PlayerSummary, "club_name"> & { clubs: { name: string } | null };

function toPlayerSummary(row: unknown): PlayerSummary {
  const { clubs, ...rest } = row as PlayerRow;
  return { ...(rest as Omit<PlayerSummary, "club_name">), club_name: clubs?.name ?? null };
}

async function memberIds(
  supabase: SupabaseClient,
  table: string,
  column: string,
  value: string,
): Promise<string[]> {
  const { data, error } = await supabase.from(table).select("player_id").eq(column, value);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { player_id: string }[]).map((r) => r.player_id);
}

/**
 * Server-side, paginated, filtered player search. Enrollment surfaces never
 * load the whole catalog into the browser — organizations with 10k+ players
 * page through this endpoint (default 50 rows) with all filters applied in SQL.
 */
export const searchPlayersPage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => searchPlayersPageSchema.parse(data))
  .handler(async ({ data, context }): Promise<PagedPlayers> => {
    const org = await getCurrentOrganization(context);
    const supabase = context.supabase;

    // Source restriction (club / previous tournament).
    let restrictTo: string[] | null = null;
    if (data.sourceClubId) {
      restrictTo = await memberIds(supabase, "club_members", "club_id", data.sourceClubId);
    }
    if (data.sourceTournamentId) {
      const ids = await memberIds(
        supabase,
        "tournament_players",
        "tournament_id",
        data.sourceTournamentId,
      );
      restrictTo = restrictTo ? restrictTo.filter((id) => ids.includes(id)) : ids;
    }

    // Enrolled / not-enrolled filter against the target tournament.
    let enrolled: string[] = [];
    if (data.tournamentId && data.enrollment !== "all") {
      enrolled = await memberIds(
        supabase,
        "tournament_players",
        "tournament_id",
        data.tournamentId,
      );
      if (data.enrollment === "enrolled") {
        restrictTo = restrictTo ? restrictTo.filter((id) => enrolled.includes(id)) : enrolled;
      }
    }

    if (restrictTo && restrictTo.length === 0) {
      return { rows: [], total: 0, limit: data.limit, offset: data.offset };
    }

    let q = context.supabase
      .from("players")
      .select(PLAYER_COLUMNS, { count: "exact" })
      .eq("organization_id", org.id)
      .order("rating", { ascending: false })
      .order("name", { ascending: true });

    if (restrictTo) q = q.in("id", restrictTo);
    if (data.enrollment === "not_enrolled" && enrolled.length > 0) {
      q = q.not("id", "in", `(${enrolled.join(",")})`);
    }
    const search = data.search?.trim();
    if (search) q = q.ilike("name", `%${search}%`);
    if (data.clubId) q = q.eq("club_id", data.clubId);
    if (data.federation?.trim()) q = q.ilike("federation", `%${data.federation.trim()}%`);
    if (data.ratingMin != null) q = q.gte("rating", data.ratingMin);
    if (data.ratingMax != null) q = q.lte("rating", data.ratingMax);
    if (data.playerType) q = q.eq("player_type", data.playerType);

    const { data: rows, error, count } = await q.range(data.offset, data.offset + data.limit - 1);
    if (error) throw new Error(error.message);
    return {
      rows: (rows ?? []).map(toPlayerSummary),
      total: count ?? 0,
      limit: data.limit,
      offset: data.offset,
    };
  });

const sourceTournamentSchema = z.object({ exclude_id: z.guid().optional() });

export interface SourceTournament {
  id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
}

/** Tournaments in the org that can be used as an enrollment source. */
export const listSourceTournaments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => sourceTournamentSchema.parse(data ?? {}))
  .handler(async ({ data, context }): Promise<SourceTournament[]> => {
    const org = await getCurrentOrganization(context);
    let q = context.supabase
      .from("tournaments")
      .select("id, name, slug, status, created_at")
      .eq("organization_id", org.id)
      .order("created_at", { ascending: false });
    if (data.exclude_id) q = q.neq("id", data.exclude_id);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return (rows ?? []) as SourceTournament[];
  });

const clubCandidatesSchema = z.object({ club_id: z.guid() });

/**
 * Read-only club member list used by the tournament "Add from club" flow.
 * One request per club (no N+1): membership and the player fields the picker
 * searches on are fetched together, scoped to the caller's organization.
 * This never writes to `club_members` or `players`.
 */
export const listClubEnrollmentCandidates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => clubCandidatesSchema.parse(data))
  .handler(async ({ data, context }): Promise<ClubCandidate[]> => {
    const org = await getCurrentOrganization(context);

    const { data: club, error: clubError } = await context.supabase
      .from("clubs")
      .select("id")
      .eq("id", data.club_id)
      .eq("organization_id", org.id)
      .maybeSingle();
    if (clubError) throw new Error(clubError.message);
    if (!club) throw serverError("You don't have access to this club.", 403);

    const { data: rows, error } = await context.supabase
      .from("club_members")
      .select("players!inner(id, name, rating, federation, phone, external_id, organization_id)")
      .eq("club_id", data.club_id)
      .eq("players.organization_id", org.id);
    if (error) throw new Error(error.message);

    return (rows ?? [])
      .map((row) => {
        const { organization_id: _org, ...player } = (
          row as unknown as { players: ClubCandidate & { organization_id: string } }
        ).players;
        return player as ClubCandidate;
      })
      .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
  });
