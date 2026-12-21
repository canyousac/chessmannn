// Online Tournaments, Phase 9C — one organizer view of every player's stage:
// Registered -> Lichess connected -> Eligible -> Joined -> Playing -> Completed.
//
// Read-only. Organizer capability is checked first through the caller's own
// client; only then are cross-player rows read with the service role (other
// players' Lichess links are not readable through RLS). Playing/completed come
// from the Phase 8 result cache — no extra Lichess request is made here.

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import { participantStage, type ParticipantStage } from "@/lib/online/participation";

export interface ParticipantLifecycleRow {
  key: string;
  name: string;
  lichessUsername: string | null;
  stage: ParticipantStage;
  gamesCompleted: number;
}

export interface ParticipantLifecycleView {
  format: "arena" | "swiss";
  tournamentFinished: boolean;
  lastSyncedAt: string | null;
  rows: ParticipantLifecycleRow[];
}

export const getParticipantLifecycle = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tournamentId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<ParticipantLifecycleView> => {
    const { callerCanManageTournament } = await import("@/services/online/tournamentRole");
    if (!(await callerCanManageTournament(context.supabase, data.tournamentId))) {
      throw serverError("Only the tournament organizer can see participants.", 403);
    }
    const { syncAdminClient } = await import("@/services/online/resultSync.server");
    const db = syncAdminClient() as SupabaseClient;
    const tid = data.tournamentId;

    const [{ data: t }, { data: integ }, { data: roster }, { data: links }, { data: lobby }] =
      await Promise.all([
        db.from("tournaments").select("status").eq("id", tid).maybeSingle(),
        db
          .from("online_tournament_integrations")
          .select(
            "id, status, external_tournament_id, external_tournament_type, results_final, last_synced_at",
          )
          .eq("tournament_id", tid)
          .neq("status", "detached")
          .maybeSingle(),
        db.from("tournament_players").select("id, players(name)").eq("tournament_id", tid),
        db
          .from("tournament_participants")
          .select("profile_id, tournament_player_id")
          .eq("tournament_id", tid)
          .eq("status", "active"),
        db
          .from("online_tournament_participants")
          .select("id, profile_id, state, external_tournament_id")
          .eq("tournament_id", tid),
      ]);

    const integration = integ as null | {
      id: string;
      status: string;
      external_tournament_id: string | null;
      external_tournament_type: string;
      results_final: boolean;
      last_synced_at: string | null;
    };
    const format = integration?.external_tournament_type === "swiss" ? "swiss" : "arena";
    const externalId = integration?.status === "linked" ? integration.external_tournament_id : null;
    const finished =
      Boolean(integration?.results_final) ||
      (t as { status?: string } | null)?.status === "finished";

    const linkRows = (links ?? []) as { profile_id: string; tournament_player_id: string | null }[];
    const lobbyRows = (lobby ?? []) as {
      id: string;
      profile_id: string;
      state: string;
      external_tournament_id: string | null;
    }[];
    const profileIds = [
      ...new Set([...linkRows.map((l) => l.profile_id), ...lobbyRows.map((l) => l.profile_id)]),
    ];

    const [{ data: accts }, { data: profiles }, { data: members }, { data: games }] =
      await Promise.all([
        profileIds.length
          ? db
              .from("player_lichess_accounts")
              .select("profile_id, lichess_username, lichess_user_id")
              .eq("connection_status", "connected")
              .in("profile_id", profileIds)
          : Promise.resolve({ data: [] }),
        profileIds.length
          ? db.from("profiles").select("id, display_name").in("id", profileIds)
          : Promise.resolve({ data: [] }),
        format === "swiss" && profileIds.length
          ? db
              .from("lichess_team_memberships")
              .select("profile_id")
              .eq("status", "member")
              .in("profile_id", profileIds)
          : Promise.resolve({ data: [] }),
        integration
          ? db
              .from("online_tournament_games")
              .select("white_participant_id, black_participant_id, finished, outcome")
              .eq("integration_id", integration.id)
          : Promise.resolve({ data: [] }),
      ]);

    const acct = new Map(
      (
        (accts ?? []) as {
          profile_id: string;
          lichess_username: string | null;
          lichess_user_id: string | null;
        }[]
      ).map((a) => [a.profile_id, a.lichess_username ?? a.lichess_user_id]),
    );
    const names = new Map(
      ((profiles ?? []) as { id: string; display_name: string | null }[]).map((p) => [
        p.id,
        p.display_name,
      ]),
    );
    const memberSet = new Set(
      ((members ?? []) as { profile_id: string }[]).map((m) => m.profile_id),
    );
    const lobbyByProfile = new Map(lobbyRows.map((l) => [l.profile_id, l]));
    const played = new Map<string, { done: number; live: boolean }>();
    for (const g of (games ?? []) as {
      white_participant_id: string | null;
      black_participant_id: string | null;
      finished: boolean;
      outcome: string;
    }[]) {
      for (const pid of [g.white_participant_id, g.black_participant_id]) {
        if (!pid) continue;
        const s = played.get(pid) ?? { done: 0, live: false };
        if (g.finished && g.outcome !== "void") s.done++;
        if (!g.finished) s.live = true;
        played.set(pid, s);
      }
    }

    const build = (key: string, rosterName: string | null, profileId: string | null) => {
      const lob = profileId ? lobbyByProfile.get(profileId) : undefined;
      const joined =
        !!lob &&
        lob.state === "joined" &&
        !!externalId &&
        lob.external_tournament_id === externalId;
      const stats = lob ? played.get(lob.id) : undefined;
      const connected = profileId ? acct.has(profileId) : false;
      return {
        key,
        name: rosterName ?? (profileId ? names.get(profileId) : null) ?? "Player",
        lichessUsername: profileId ? (acct.get(profileId) ?? null) : null,
        gamesCompleted: stats?.done ?? 0,
        stage: participantStage({
          hasAccount: !!profileId,
          lichessConnected: connected,
          eligible: connected && (format === "arena" || memberSet.has(profileId!)),
          joined,
          playing: !finished && !!stats?.live,
          gamesCompleted: stats?.done ?? 0,
          tournamentFinished: finished,
        }),
      };
    };

    const rows: ParticipantLifecycleRow[] = [];
    const seen = new Set<string>();
    const profileByRoster = new Map(
      linkRows
        .filter((l) => l.tournament_player_id)
        .map((l) => [l.tournament_player_id!, l.profile_id]),
    );
    for (const r of (roster ?? []) as {
      id: string;
      players: { name: string } | { name: string }[] | null;
    }[]) {
      const pl = Array.isArray(r.players) ? r.players[0] : r.players;
      const pid = profileByRoster.get(r.id) ?? null;
      if (pid) seen.add(pid);
      rows.push(build(`tp:${r.id}`, pl?.name ?? null, pid));
    }
    for (const pid of profileIds) {
      if (seen.has(pid)) continue;
      rows.push(build(`p:${pid}`, null, pid));
    }

    return {
      format,
      tournamentFinished: finished,
      lastSyncedAt: integration?.last_synced_at ?? null,
      rows,
    };
  });
