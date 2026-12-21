// Online Tournaments, Phase 8 — pure result-synchronization rules.
//
// Browser-safe, no I/O. Lichess is authoritative: these helpers only
// translate official export payloads into cache rows. Nothing here decides a
// result on its own — the outcome is a direct function of Lichess's `status`
// and `winner` fields.
//
// Verified against the official spec (lichess-org/api, v2.0.162):
//   GET /api/tournament/{id}/games  -> NDJSON GameJson, newest first
//   GET /api/swiss/{id}/games       -> NDJSON GameJson, oldest first
//   GET /api/tournament/{id}/results-> NDJSON { rank, score:int, rating, username, performance }
//   GET /api/swiss/{id}/results     -> NDJSON { rank, points, tieBreak, rating, username, performance, absent? }
// The export does not promise finished-only games, so unfinished statuses are
// kept as `pending` and never count as a result.

import { z } from "zod";

export type SyncFormat = "arena" | "swiss";
export type GameOutcome = "white" | "black" | "draw" | "void" | "pending";

/** Lichess statuses for a game that is not over yet. */
export const UNFINISHED_STATUSES = ["created", "started"] as const;
/** Finished, but no game result counts (Lichess scores nothing). */
export const VOID_STATUSES = ["aborted", "noStart"] as const;

/** Official cadence guidance: re-sync a tournament at most this often on demand. */
export const ON_DEMAND_MIN_INTERVAL_MS = 60_000;
/** Lease length; longer than any single run's time budget. */
export const SYNC_LEASE_SECONDS = 120;
/** Hard cap on lines read from any one NDJSON stream. */
export const MAX_STREAM_LINES = 20_000;
/** Max ids per POST /api/games/export/_ids (official limit is 300). */
export const EXPORT_IDS_BATCH = 300;

export function isFinishedStatus(status: string): boolean {
  return !(UNFINISHED_STATUSES as readonly string[]).includes(status);
}

export function outcomeOf(status: string, winner: string | null | undefined): GameOutcome {
  if (!isFinishedStatus(status)) return "pending";
  if ((VOID_STATUSES as readonly string[]).includes(status)) return "void";
  if (winner === "white" || winner === "black") return winner;
  if (status === "unknownFinish") return "void";
  return "draw";
}

export function outcomeLabel(outcome: GameOutcome): string {
  switch (outcome) {
    case "white":
      return "1–0";
    case "black":
      return "0–1";
    case "draw":
      return "½–½";
    case "void":
      return "Void";
    default:
      return "In progress";
  }
}

const gamePlayerSchema = z
  .object({
    user: z.object({ id: z.string().optional(), name: z.string().optional() }).partial().optional(),
  })
  .passthrough();

export const lichessGameSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9]{8}$/),
    status: z.string().min(1).max(40),
    winner: z.enum(["white", "black"]).optional(),
    rated: z.boolean().optional(),
    createdAt: z.number().optional(),
    lastMoveAt: z.number().optional(),
    players: z.object({ white: gamePlayerSchema, black: gamePlayerSchema }).partial().optional(),
    arenaTour: z.object({ id: z.string() }).partial().optional(),
    swissTour: z.object({ id: z.string() }).partial().optional(),
  })
  .passthrough();

export type LichessGame = z.infer<typeof lichessGameSchema>;

export interface GameRow {
  lichess_game_id: string;
  white_lichess_user_id: string | null;
  black_lichess_user_id: string | null;
  white_username: string | null;
  black_username: string | null;
  status: string;
  winner: "white" | "black" | null;
  outcome: GameOutcome;
  finished: boolean;
  rated: boolean | null;
  started_at: string | null;
  last_move_at: string | null;
}

const iso = (ms: number | undefined) =>
  typeof ms === "number" ? new Date(ms).toISOString() : null;

/** Parse one NDJSON line; returns null for blank or invalid lines. */
export function parseGameLine(line: string): LichessGame | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed = lichessGameSchema.safeParse(JSON.parse(trimmed));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A game belongs to this tournament only when Lichess says so (or omits the tag). */
export function belongsTo(game: LichessGame, format: SyncFormat, externalId: string): boolean {
  const tag = format === "arena" ? game.arenaTour?.id : game.swissTour?.id;
  return tag === undefined || tag === externalId;
}

export function toGameRow(game: LichessGame): GameRow {
  const white = game.players?.white?.user;
  const black = game.players?.black?.user;
  const outcome = outcomeOf(game.status, game.winner);
  return {
    lichess_game_id: game.id,
    white_lichess_user_id: white?.id?.toLowerCase() ?? null,
    black_lichess_user_id: black?.id?.toLowerCase() ?? null,
    white_username: white?.name ?? null,
    black_username: black?.name ?? null,
    status: game.status,
    winner: game.winner ?? null,
    outcome,
    finished: outcome !== "pending",
    rated: game.rated ?? null,
    started_at: iso(game.createdAt),
    last_move_at: iso(game.lastMoveAt),
  };
}

/** True when an incoming row would change nothing (finished games are immutable). */
export function sameGame(a: Partial<GameRow>, b: GameRow): boolean {
  return (
    a.status === b.status &&
    (a.winner ?? null) === b.winner &&
    a.outcome === b.outcome &&
    a.finished === b.finished
  );
}

const arenaStandingSchema = z
  .object({
    rank: z.number().int(),
    score: z.number(),
    rating: z.number().int().optional(),
    username: z.string().min(1),
    performance: z.number().int().optional(),
  })
  .passthrough();

const swissStandingSchema = z
  .object({
    rank: z.number().int(),
    points: z.number(),
    tieBreak: z.number().optional(),
    rating: z.number().int().optional(),
    username: z.string().min(1),
    performance: z.number().int().optional(),
    absent: z.boolean().optional(),
  })
  .passthrough();

export interface StandingRow {
  lichess_username_key: string;
  lichess_username: string;
  rank: number;
  score: number;
  tie_break: number | null;
  rating: number | null;
  performance: number | null;
  absent: boolean;
}

export function parseStandingLine(line: string, format: SyncFormat): StandingRow | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (format === "arena") {
    const p = arenaStandingSchema.safeParse(raw);
    if (!p.success) return null;
    return {
      lichess_username_key: p.data.username.toLowerCase(),
      lichess_username: p.data.username,
      rank: p.data.rank,
      score: p.data.score,
      tie_break: null,
      rating: p.data.rating ?? null,
      performance: p.data.performance ?? null,
      absent: false,
    };
  }
  const p = swissStandingSchema.safeParse(raw);
  if (!p.success) return null;
  return {
    lichess_username_key: p.data.username.toLowerCase(),
    lichess_username: p.data.username,
    rank: p.data.rank,
    score: p.data.points,
    tie_break: p.data.tieBreak ?? null,
    rating: p.data.rating ?? null,
    performance: p.data.performance ?? null,
    absent: p.data.absent ?? false,
  };
}

/** Official Lichess paths used by the sync; nothing else is ever called. */
export function syncPaths(format: SyncFormat, externalId: string) {
  const id = encodeURIComponent(externalId);
  const base = format === "arena" ? `/api/tournament/${id}` : `/api/swiss/${id}`;
  return {
    status: base,
    games: `${base}/games?moves=false&tags=false&pgnInJson=false`,
    results: `${base}/results`,
    exportIds: "/api/games/export/_ids?moves=false&tags=false",
  };
}

/** Arena: `isFinished`; Swiss: `status === "finished"`. */
export function tournamentFinished(format: SyncFormat, body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return format === "arena" ? b["isFinished"] === true : b["status"] === "finished";
}

/** Arena: started once `secondsToStart` is gone or it's finished. Swiss: status. */
export function tournamentStarted(format: SyncFormat, body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (tournamentFinished(format, body)) return true;
  if (format === "arena")
    return b["isStarted"] === true || typeof b["secondsToFinish"] === "number";
  return b["status"] === "started";
}

/** On-demand sync is skipped when the cache is still fresh. */
export function onDemandSyncDue(lastSyncedAt: string | null, now: number = Date.now()): boolean {
  if (!lastSyncedAt) return true;
  const t = Date.parse(lastSyncedAt);
  return Number.isNaN(t) || now - t >= ON_DEMAND_MIN_INTERVAL_MS;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Phase 9A — ChessManager statuses that may be moved to `finished` once Lichess
 * reports the online tournament finished and results are final. Forward-only:
 * `finished`/`archived` are never touched, and offline tournaments never are.
 */
export const FINISHABLE_TOURNAMENT_STATUSES = ["draft", "registration", "running"] as const;

export function shouldFinishTournament(
  mode: string | null | undefined,
  status: string | null | undefined,
  resultsFinal: boolean,
): boolean {
  return (
    resultsFinal &&
    mode === "online" &&
    (FINISHABLE_TOURNAMENT_STATUSES as readonly string[]).includes(status ?? "")
  );
}
