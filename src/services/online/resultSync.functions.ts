// Online Tournaments, Phase 8 — results/standings reads and on-demand sync.
//
// Reads go through the caller's own client, so RLS (can_read_tournament)
// decides visibility. The on-demand sync is throttled by the cache age and
// the per-tournament lease, so repeated clicks cannot hammer Lichess. No
// browser can write results: the only writer is the server sync routine.

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import { onDemandSyncDue, type GameOutcome } from "@/lib/online/result-sync";

const input = z.object({ tournamentId: z.string().uuid() });

/** Phase 9B: a Lichess player, linked to a ChessManager player only by exact Lichess id. */
export interface OnlinePlayerView {
  username: string;
  displayName: string | null;
}

export interface OnlineGameView {
  gameId: string;
  white: string | null;
  black: string | null;
  whitePlayer: OnlinePlayerView | null;
  blackPlayer: OnlinePlayerView | null;
  outcome: GameOutcome;
  status: string;
  startedAt: string | null;
}

export interface OnlineStandingView {
  rank: number;
  username: string;
  displayName: string | null;
  score: number;
  tieBreak: number | null;
  performance: number | null;
  absent: boolean;
}

export interface OnlineResultsView {
  linked: boolean;
  format: "arena" | "swiss";
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  resultsFinal: boolean;
  standings: OnlineStandingView[];
  games: OnlineGameView[];
}

export const getOnlineResults = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }): Promise<OnlineResultsView> => {
    const supabase = context.supabase as unknown as SupabaseClient;
    const { data: integ } = await supabase
      .from("online_tournament_integrations")
      .select(
        "id, status, external_tournament_type, last_synced_at, last_sync_error, results_final",
      )
      .eq("tournament_id", data.tournamentId)
      .neq("status", "detached")
      .maybeSingle();
    const row = integ as null | {
      id: string;
      status: string;
      external_tournament_type: string;
      last_synced_at: string | null;
      last_sync_error: string | null;
      results_final: boolean;
    };
    const format = row?.external_tournament_type === "swiss" ? "swiss" : "arena";
    if (!row || row.status !== "linked") {
      return {
        linked: false,
        format,
        lastSyncedAt: null,
        lastSyncError: null,
        resultsFinal: false,
        standings: [],
        games: [],
      };
    }

    const [{ data: standings }, { data: games }] = await Promise.all([
      supabase
        .from("online_tournament_standings")
        .select("rank, lichess_username, score, tie_break, performance, absent")
        .eq("integration_id", row.id)
        .order("rank", { ascending: true })
        .limit(500),
      supabase
        .from("online_tournament_games")
        .select(
          "lichess_game_id, white_username, black_username, white_lichess_user_id, black_lichess_user_id, outcome, status, started_at",
        )
        .eq("integration_id", row.id)
        .order("started_at", { ascending: false })
        .limit(200),
    ]);

    // Names resolved server-side after RLS confirmed the caller may read this
    // tournament; only display names leave the server.
    const { identityMap, syncAdminClient } = await import("@/services/online/resultSync.server");
    const names = await identityMap(syncAdminClient(), data.tournamentId);
    const player = (id: unknown, username: unknown): OnlinePlayerView | null => {
      if (typeof username !== "string" || !username) return null;
      const key = typeof id === "string" && id ? id.toLowerCase() : username.toLowerCase();
      return { username, displayName: names.get(key) ?? null };
    };

    return {
      linked: true,
      format,
      lastSyncedAt: row.last_synced_at,
      lastSyncError: row.last_sync_error,
      resultsFinal: row.results_final,
      standings: ((standings ?? []) as Record<string, unknown>[]).map((s) => ({
        rank: Number(s["rank"]),
        username: String(s["lichess_username"]),
        displayName: names.get(String(s["lichess_username"]).toLowerCase()) ?? null,
        score: Number(s["score"]),
        tieBreak: s["tie_break"] == null ? null : Number(s["tie_break"]),
        performance: s["performance"] == null ? null : Number(s["performance"]),
        absent: s["absent"] === true,
      })),
      games: ((games ?? []) as Record<string, unknown>[]).map((g) => ({
        gameId: String(g["lichess_game_id"]),
        white: (g["white_username"] as string | null) ?? null,
        black: (g["black_username"] as string | null) ?? null,
        whitePlayer: player(g["white_lichess_user_id"], g["white_username"]),
        blackPlayer: player(g["black_lichess_user_id"], g["black_username"]),
        outcome: g["outcome"] as GameOutcome,
        status: String(g["status"]),
        startedAt: (g["started_at"] as string | null) ?? null,
      })),
    };
  });

export const requestOnlineSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as unknown as SupabaseClient;
    // Authorization: the caller must be able to read this tournament.
    const { data: t } = await supabase
      .from("tournaments")
      .select("id")
      .eq("id", data.tournamentId)
      .maybeSingle();
    if (!t) throw serverError("Tournament not found.", 404);

    const { SYNC_INTEGRATION_COLS, finishOnlineTournament, syncAdminClient, syncIntegration } =
      await import("@/services/online/resultSync.server");
    const db = syncAdminClient();
    const { data: integ } = await db
      .from("online_tournament_integrations")
      .select(SYNC_INTEGRATION_COLS)
      .eq("tournament_id", data.tournamentId)
      .eq("status", "linked")
      .not("external_tournament_id", "is", null)
      .maybeSingle();
    if (!integ) return { ran: false as const, reason: "not_linked" };
    const integration = integ as Parameters<typeof syncIntegration>[0];
    if (integration.results_final) {
      // Phase 9A: idempotent; heals a finish that did not land earlier.
      await finishOnlineTournament(db, data.tournamentId);
      return { ran: false as const, reason: "final" };
    }
    if (!onDemandSyncDue(integration.last_synced_at))
      return { ran: false as const, reason: "fresh" };

    const report = await syncIntegration(integration, { db, budgetMs: 20_000 });
    return {
      ran: !report.skipped,
      reason: report.skipped ?? report.error ?? "ok",
    };
  });
