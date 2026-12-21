/**
 * Tournament participant access — server functions.
 *
 * Organizer side: grant / revoke / list participant links, gated by the SAME
 * operation guard that already protects the player roster. No new permission
 * is introduced.
 *
 * Player side: "tournaments I'm playing in" — the caller's own active links,
 * read under their own RLS, never another player's.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import { serverError } from "@/lib/server-error";

const grantSchema = z.object({
  tournamentId: z.string().uuid(),
  /** Username or email of an existing ChessManager account. */
  identity: z.string().min(1).max(320),
});

const revokeSchema = z.object({
  tournamentId: z.string().uuid(),
  profileId: z.string().uuid(),
});

const listSchema = z.object({ tournamentId: z.string().uuid() });

export interface ParticipantAccessEntry {
  profileId: string;
  displayName: string | null;
  username: string | null;
  source: "registration" | "invite";
  status: "active" | "revoked";
  createdAt: string;
}

export interface PlayingTournament {
  id: string;
  name: string;
  slug: string;
  mode: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
}

/** Organizer grants one player read access to this one tournament. */
export const grantTournamentParticipantAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => grantSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ profileId: string }> => {
    await authorizeTournamentOperation(context, data.tournamentId, "players.enroll");
    const { findProfileByIdentity, grantParticipantAccess } =
      await import("@/services/online/participantAccess.server");
    const profileId = await findProfileByIdentity(data.identity);
    if (!profileId) throw serverError("No ChessManager account matches that name or email.", 404);
    await grantParticipantAccess({
      tournamentId: data.tournamentId,
      profileId,
      grantedBy: context.userId,
      source: "invite",
    });
    return { profileId };
  });

/** Organizer withdraws that access again. The link row is kept, marked revoked. */
export const revokeTournamentParticipantAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => revokeSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    await authorizeTournamentOperation(context, data.tournamentId, "players.unenroll");
    const { revokeParticipantAccess } = await import("@/services/online/participantAccess.server");
    await revokeParticipantAccess(data.tournamentId, data.profileId);
    // Revoked access ends any live-game authorization remembered for them.
    const { forgetAuthorizedPlayer } = await import("@/services/online/liveAuthorization.server");
    forgetAuthorizedPlayer(data.profileId, data.tournamentId);
    return { ok: true };
  });

/** Organizer view of who holds participant access. */
export const listTournamentParticipantAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => listSchema.parse(data))
  .handler(async ({ data, context }): Promise<ParticipantAccessEntry[]> => {
    await authorizeTournamentOperation(context, data.tournamentId, "players.read");
    const { data: rows, error } = await context.supabase
      .from("tournament_participants")
      .select("profile_id, source, status, created_at, profiles(display_name, username)")
      .eq("tournament_id", data.tournamentId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return ((rows ?? []) as unknown as ParticipantAccessRowWithProfile[]).map((row) => ({
      profileId: row.profile_id,
      displayName: row.profiles?.display_name ?? null,
      username: row.profiles?.username ?? null,
      source: row.source,
      status: row.status,
      createdAt: row.created_at,
    }));
  });

interface ParticipantAccessRowWithProfile {
  profile_id: string;
  source: "registration" | "invite";
  status: "active" | "revoked";
  created_at: string;
  profiles: { display_name: string | null; username: string | null } | null;
}

/**
 * The player's own list. Reads only rows where `profile_id = auth.uid()`
 * (own-row RLS), so one participant can never enumerate another's.
 */
export const listMyPlayingTournaments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PlayingTournament[]> => {
    const { data: rows, error } = await context.supabase
      .from("tournament_participants")
      .select("tournament_id, tournaments(id, name, slug, mode, status, start_date, end_date)")
      .eq("profile_id", context.userId)
      .eq("status", "active");
    if (error) throw new Error(error.message);
    return ((rows ?? []) as unknown as PlayingRow[])
      .map((row) => row.tournaments)
      .filter((t): t is NonNullable<PlayingRow["tournaments"]> => Boolean(t))
      .map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        mode: t.mode,
        status: t.status,
        startDate: t.start_date ?? null,
        endDate: t.end_date ?? null,
      }));
  });

interface PlayingRow {
  tournament_id: string;
  tournaments: {
    id: string;
    name: string;
    slug: string;
    mode: string;
    status: string;
    start_date: string | null;
    end_date: string | null;
  } | null;
}
