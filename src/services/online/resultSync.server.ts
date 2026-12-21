// Online Tournaments, Phase 8 — centralized result synchronization.
//
// Server-only. One idempotent routine, `syncIntegration`, is shared by the
// cron route and the on-demand server function. It needs no browser, no player
// session and no player token: every endpoint used is a public, official
// Lichess export (see src/lib/online/result-sync.ts for the verified list).
//
// Guarantees
//   * Lichess is authoritative — rows mirror `status`/`winner`; standings are
//     Lichess's own snapshot, never recomputed.
//   * Idempotent — `lichess_game_id` is unique; unchanged rows are not written.
//   * No overlap — a per-tournament lease (claim_online_sync_lease).
//   * Catch-up — a missed run loses nothing: the next one re-reads Lichess.
//   * Polite — one request at a time; a 429 stops the run for a full minute.
//
// Strategy per run
//   1. Read tournament status.
//   2. Read the games export. Arena is newest-first, so during a running Arena
//      the read stops after a streak of already-known finished games.
//   3. Refresh games previously seen unfinished via POST /api/games/export/_ids.
//   4. Replace the standings snapshot from /results.
//   5. Once Lichess reports the tournament finished, a resumable per-player
//      reconciliation (`?player=`) re-reads every player's games, then the
//      integration is marked `results_final` and never synced again.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getServiceRoleKey } from "@/integrations/supabase/client.server";
import { createRateLimitGate } from "@/lib/online/rate-limit";
import {
  EXPORT_IDS_BATCH,
  MAX_STREAM_LINES,
  SYNC_LEASE_SECONDS,
  belongsTo,
  chunk,
  FINISHABLE_TOURNAMENT_STATUSES,
  parseGameLine,
  parseStandingLine,
  sameGame,
  syncPaths,
  toGameRow,
  tournamentFinished,
  tournamentStarted,
  type GameRow,
  type StandingRow,
  type SyncFormat,
} from "@/lib/online/result-sync";

const LICHESS_ORIGIN = "https://lichess.org";
const REQUEST_TIMEOUT_MS = 20_000;
/** Stop a running-Arena scan after this many consecutive already-known finished games. */
export const KNOWN_STREAK_STOP = 100;
/** Default wall-clock budget for one run (below the lease length). */
export const DEFAULT_RUN_BUDGET_MS = 45_000;

export class SyncRateLimitedError extends Error {
  constructor() {
    super("Lichess rate limit — retry after a minute.");
  }
}
class BudgetExceeded extends Error {}

/* -------------------------------------------------------------------------- */
/* Lichess access: serialized, 429-aware                                      */
/* -------------------------------------------------------------------------- */

const gate = createRateLimitGate();
let queue: Promise<unknown> = Promise.resolve();

function sequence<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Test seam. */
export function resetResultSyncState(): void {
  gate.reset();
  queue = Promise.resolve();
}

type Fetch = typeof fetch;
let fetchImpl: Fetch = (...args) => fetch(...args);
/** Test seam: inject a fake Lichess. */
export function setResultSyncFetch(f: Fetch | null): void {
  fetchImpl = f ?? ((...args) => fetch(...args));
}

async function lichess(path: string, init: RequestInit = {}, deadline: number): Promise<Response> {
  if (gate.isCoolingDown()) throw new SyncRateLimitedError();
  const controller = new AbortController();
  const timeout = Math.max(1, Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now()));
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetchImpl(`${LICHESS_ORIGIN}${path}`, { ...init, signal: controller.signal });
    gate.noteStatus(res.status);
    if (res.status === 429) throw new SyncRateLimitedError();
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Stream an NDJSON body line by line. `onLine` returning `false` stops early.
 * Returns true when the stream ended naturally (complete read).
 */
async function streamLines(
  res: Response,
  onLine: (line: string) => boolean | void,
  deadline: number,
): Promise<boolean> {
  if (!res.body) {
    const text = await res.text();
    for (const line of text.split("\n")) if (onLine(line) === false) return false;
    return true;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let count = 0;
  try {
    for (;;) {
      if (Date.now() > deadline) throw new BudgetExceeded();
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (++count > MAX_STREAM_LINES) return false;
        if (onLine(line) === false) return false;
      }
    }
    if (buffer.trim()) onLine(buffer);
    return true;
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

const NDJSON = { Accept: "application/x-ndjson" };

/* -------------------------------------------------------------------------- */
/* Database                                                                    */
/* -------------------------------------------------------------------------- */

export function syncAdminClient(): SupabaseClient {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const key = getServiceRoleKey();
  if (!url || !key) throw new Error("Online result sync is not configured on this server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export interface SyncIntegration {
  id: string;
  tournament_id: string;
  external_tournament_id: string;
  external_tournament_type: string;
  metadata: Record<string, unknown> | null;
  results_final: boolean;
  last_synced_at: string | null;
}

export const SYNC_INTEGRATION_COLS =
  "id, tournament_id, external_tournament_id, external_tournament_type, metadata, results_final, last_synced_at";

export interface SyncReport {
  integrationId: string;
  skipped?: "lease_held" | "final" | "not_started";
  gamesWritten: number;
  gamesSeen: number;
  standings: number;
  finished: boolean;
  resultsFinal: boolean;
  complete: boolean;
  error?: string;
}

async function participantMap(db: SupabaseClient, tournamentId: string) {
  const map = new Map<string, string>();
  const { data: parts } = await db
    .from("online_tournament_participants")
    .select("id, profile_id")
    .eq("tournament_id", tournamentId);
  const rows = (parts ?? []) as { id: string; profile_id: string }[];
  if (rows.length === 0) return map;
  for (const ids of chunk(
    rows.map((r) => r.profile_id),
    200,
  )) {
    const { data: accts } = await db
      .from("player_lichess_accounts")
      .select("profile_id, lichess_user_id")
      .in("profile_id", ids);
    for (const a of (accts ?? []) as { profile_id: string; lichess_user_id: string | null }[]) {
      const part = rows.find((r) => r.profile_id === a.profile_id);
      if (part && a.lichess_user_id) map.set(a.lichess_user_id.toLowerCase(), part.id);
    }
  }
  return map;
}

type Existing = Pick<GameRow, "lichess_game_id" | "status" | "winner" | "outcome" | "finished">;

async function loadExisting(db: SupabaseClient, integrationId: string) {
  const out = new Map<string, Existing>();
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await db
      .from("online_tournament_games")
      .select("lichess_game_id, status, winner, outcome, finished")
      .eq("integration_id", integrationId)
      .range(from, from + pageSize - 1);
    if (error) throw new Error("Could not read cached games.");
    for (const r of (data ?? []) as Existing[]) out.set(r.lichess_game_id, r);
    if (!data || data.length < pageSize) break;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* The run                                                                     */
/* -------------------------------------------------------------------------- */

export interface SyncOptions {
  budgetMs?: number;
  db?: SupabaseClient;
}

export async function syncIntegration(
  integration: SyncIntegration,
  options: SyncOptions = {},
): Promise<SyncReport> {
  const db = options.db ?? syncAdminClient();
  const report: SyncReport = {
    integrationId: integration.id,
    gamesWritten: 0,
    gamesSeen: 0,
    standings: 0,
    finished: false,
    resultsFinal: integration.results_final,
    complete: false,
  };
  if (integration.results_final) {
    await finishOnlineTournament(db, integration.tournament_id);
    return { ...report, skipped: "final" };
  }

  const { data: claimed, error: claimError } = await db.rpc("claim_online_sync_lease", {
    _integration_id: integration.id,
    _lease_seconds: SYNC_LEASE_SECONDS,
  });
  if (claimError || claimed !== true) return { ...report, skipped: "lease_held" };

  const deadline = Date.now() + (options.budgetMs ?? DEFAULT_RUN_BUDGET_MS);
  const format: SyncFormat = integration.external_tournament_type === "swiss" ? "swiss" : "arena";
  const externalId = integration.external_tournament_id;
  const paths = syncPaths(format, externalId);
  const metadata = { ...(integration.metadata ?? {}) };
  let error: string | null = null;

  try {
    await sequence(async () => {
      // 1. Status
      const statusRes = await lichess(
        paths.status,
        { headers: { Accept: "application/json" } },
        deadline,
      );
      if (!statusRes.ok) throw new Error(`Lichess status ${statusRes.status}`);
      const statusBody: unknown = await statusRes.json();
      report.finished = tournamentFinished(format, statusBody);
      if (!tournamentStarted(format, statusBody)) {
        report.skipped = "not_started";
        return;
      }

      const existing = await loadExisting(db, integration.id);
      const participants = await participantMap(db, integration.tournament_id);
      const pending = new Map<string, GameRow>();

      const accept = (line: string): "known" | "new" | "skip" => {
        const game = parseGameLine(line);
        if (!game || !belongsTo(game, format, externalId)) return "skip";
        report.gamesSeen++;
        const row = toGameRow(game);
        const prev = existing.get(row.lichess_game_id);
        if (prev && sameGame(prev, row)) return prev.finished ? "known" : "new";
        pending.set(row.lichess_game_id, row);
        return "new";
      };

      // 2. Games export
      const gamesRes = await lichess(paths.games, { headers: NDJSON }, deadline);
      if (!gamesRes.ok) throw new Error(`Lichess games ${gamesRes.status}`);
      let streak = 0;
      const earlyStop = format === "arena" && !report.finished;
      await streamLines(
        gamesRes,
        (line) => {
          const kind = accept(line);
          if (kind === "known") streak++;
          else if (kind === "new") streak = 0;
          return !(earlyStop && streak >= KNOWN_STREAK_STOP);
        },
        deadline,
      );

      // 3. Refresh games first seen unfinished
      const unfinished = [...existing.values()]
        .filter((g) => !g.finished && !pending.has(g.lichess_game_id))
        .map((g) => g.lichess_game_id);
      for (const ids of chunk(unfinished, EXPORT_IDS_BATCH)) {
        const res = await lichess(
          paths.exportIds,
          {
            method: "POST",
            headers: { ...NDJSON, "Content-Type": "text/plain" },
            body: ids.join(","),
          },
          deadline,
        );
        if (res.ok) await streamLines(res, (line) => void accept(line), deadline);
      }

      await writeGames(db, integration, pending, participants, report);

      // 4. Standings snapshot
      const resultsRes = await lichess(paths.results, { headers: NDJSON }, deadline);
      if (resultsRes.ok) {
        const standings: StandingRow[] = [];
        const complete = await streamLines(
          resultsRes,
          (line) => {
            const row = parseStandingLine(line, format);
            if (row) standings.push(row);
          },
          deadline,
        );
        if (complete) {
          await writeStandings(db, integration, standings, report.finished);
          report.standings = standings.length;
        }

        // 5. Resumable final reconciliation, per player
        if (report.finished && complete) {
          const cursor = Number(metadata["sync_final_cursor"] ?? 0) || 0;
          let i = cursor;
          for (; i < standings.length; i++) {
            if (Date.now() > deadline - 2_000) break;
            const player = encodeURIComponent(standings[i]!.lichess_username);
            const res = await lichess(
              `${paths.games}&player=${player}`,
              { headers: NDJSON },
              deadline,
            );
            if (!res.ok) break;
            await streamLines(res, (line) => void accept(line), deadline);
          }
          await writeGames(db, integration, pending, participants, report);
          metadata["sync_final_cursor"] = i;
          if (i >= standings.length) report.resultsFinal = true;
        }
      }
      report.complete = true;
    });
  } catch (e) {
    if (e instanceof SyncRateLimitedError) error = "rate_limited";
    else if (e instanceof BudgetExceeded) error = "time_budget";
    else error = "provider_unavailable";
    report.error = error;
  } finally {
    await db
      .from("online_tournament_integrations")
      .update({
        last_synced_at: new Date().toISOString(),
        last_sync_error: error,
        results_final: report.resultsFinal,
        sync_lock_until: null,
        metadata,
      })
      .eq("id", integration.id);
  }
  if (report.resultsFinal) await finishOnlineTournament(db, integration.tournament_id);
  return report;
}

/**
 * Phase 9A — Lichess finished + results final => ChessManager tournament
 * finished. Online mode only, forward-only, idempotent: the conditional update
 * matches nothing once the tournament is finished/archived or offline.
 */
export async function finishOnlineTournament(
  db: SupabaseClient,
  tournamentId: string,
): Promise<boolean> {
  try {
    const { data, error } = await db
      .from("tournaments")
      .update({ status: "finished" })
      .eq("id", tournamentId)
      .eq("mode", "online")
      .in("status", [...FINISHABLE_TOURNAMENT_STATUSES])
      .select("id");
    if (error) return false;
    return (data ?? []).length > 0;
  } catch {
    // Never let the status bridge break result sync; the next access retries.
    return false;
  }
}

/**
 * Phase 9B — exact identity only: Lichess user id (lower-case) -> ChessManager
 * display name, for this tournament's online participants with a connected
 * Lichess account. Never matches on names.
 */
export async function identityMap(
  db: SupabaseClient,
  tournamentId: string,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const { data: parts } = await db
    .from("online_tournament_participants")
    .select("profile_id")
    .eq("tournament_id", tournamentId);
  const profileIds = ((parts ?? []) as { profile_id: string }[]).map((p) => p.profile_id);
  for (const ids of chunk(profileIds, 200)) {
    const [{ data: accts }, { data: profiles }] = await Promise.all([
      db
        .from("player_lichess_accounts")
        .select("profile_id, lichess_user_id")
        .eq("connection_status", "connected")
        .in("profile_id", ids),
      db.from("profiles").select("id, display_name").in("id", ids),
    ]);
    const names = new Map(
      ((profiles ?? []) as { id: string; display_name: string | null }[]).map((p) => [
        p.id,
        p.display_name,
      ]),
    );
    for (const a of (accts ?? []) as { profile_id: string; lichess_user_id: string | null }[]) {
      const name = names.get(a.profile_id)?.trim();
      if (a.lichess_user_id && name) out.set(a.lichess_user_id.toLowerCase(), name);
    }
  }
  return out;
}

async function writeGames(
  db: SupabaseClient,
  integration: SyncIntegration,
  pending: Map<string, GameRow>,
  participants: Map<string, string>,
  report: SyncReport,
): Promise<void> {
  if (pending.size === 0) return;
  const now = new Date().toISOString();
  const rows = [...pending.values()].map((r) => ({
    ...r,
    integration_id: integration.id,
    tournament_id: integration.tournament_id,
    white_participant_id: r.white_lichess_user_id
      ? (participants.get(r.white_lichess_user_id) ?? null)
      : null,
    black_participant_id: r.black_lichess_user_id
      ? (participants.get(r.black_lichess_user_id) ?? null)
      : null,
    synced_at: now,
  }));
  for (const batch of chunk(rows, 500)) {
    const { error } = await db
      .from("online_tournament_games")
      .upsert(batch, { onConflict: "lichess_game_id" });
    if (error) throw new Error("Could not save synced games.");
    report.gamesWritten += batch.length;
  }
  pending.clear();
}

async function writeStandings(
  db: SupabaseClient,
  integration: SyncIntegration,
  standings: StandingRow[],
  isFinal: boolean,
): Promise<void> {
  const now = new Date().toISOString();
  const rows = standings.map((s) => ({
    ...s,
    integration_id: integration.id,
    tournament_id: integration.tournament_id,
    is_final: isFinal,
    synced_at: now,
  }));
  for (const batch of chunk(rows, 500)) {
    const { error } = await db
      .from("online_tournament_standings")
      .upsert(batch, { onConflict: "integration_id,lichess_username_key" });
    if (error) throw new Error("Could not save standings.");
  }
  // Drop players no longer in Lichess's snapshot.
  await db
    .from("online_tournament_standings")
    .delete()
    .eq("integration_id", integration.id)
    .lt("synced_at", now);
}

/** Integrations the cron should visit: linked, not final, least recently synced first. */
export async function dueIntegrations(db: SupabaseClient, limit = 20): Promise<SyncIntegration[]> {
  const { data, error } = await db
    .from("online_tournament_integrations")
    .select(SYNC_INTEGRATION_COLS)
    .eq("provider", "lichess")
    .eq("status", "linked")
    .eq("results_final", false)
    .not("external_tournament_id", "is", null)
    .order("last_synced_at", { ascending: true, nullsFirst: true })
    .limit(limit);
  if (error) throw new Error("Could not list online tournaments.");
  return (data ?? []) as SyncIntegration[];
}
