// Online Tournaments, Phase 6 — server-only Board API client.
//
// `*.server.ts` never reaches a client bundle, so the player's access token
// only exists inside these call frames. Nothing here is logged: not the token,
// not the Authorization header, not the raw provider body.
//
// Only official endpoints are used (https://lichess-org.github.io/api/). There
// is no scraping, no browser automation and no polling loop: the live source
// is the official ND-JSON game stream, opened once per game.
//
// Lichess asks API consumers to make one request at a time and to back off
// after HTTP 429 (https://lichess.org/page/api-tips), so the short request/
// response calls in this module are serialized. The long-lived game stream is
// deliberately NOT serialized — it would block the queue forever.

import { lichessBoardPaths, type BoardCompatibility, boardCompatibility } from "@/lib/online/board";
import { createRateLimitGate } from "@/lib/online/rate-limit";

const LICHESS_ORIGIN = "https://lichess.org";
const REQUEST_TIMEOUT_MS = 15_000;
/** Ongoing-games reads are collapsed inside this window. Presentation-safe. */
const ONGOING_CACHE_MS = 1_500;

/**
 * One request at a time PER PLAYER TOKEN.
 *
 * Lichess rate limits per token, so a single global queue made every player
 * wait behind every other player's request — the main source of the move lag
 * reported from real play. Serialization per token keeps the provider's
 * "one request at a time" guidance while letting two players move at once.
 */
const queues = new Map<string, Promise<unknown>>();

/** Stable, non-reversible key for a token. The token itself is never stored. */
function tokenKey(accessToken: string): string {
  let hash = 2166136261;
  for (let i = 0; i < accessToken.length; i += 1) {
    hash ^= accessToken.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function sequence<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const run = previous.then(task, task);
  queues.set(
    key,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

/**
 * Documented 429 back-off (https://lichess.org/page/api-tips), partitioned by
 * the same non-reversible token key as the request queue: Lichess rate limits
 * per token, so one player's 429 must not silence everybody else.
 */
const rateLimitGate = createRateLimitGate();

/** Test seam — clears the per-token cooldown. */
export function resetBoardRateLimit(accessToken?: string): void {
  rateLimitGate.reset(accessToken === undefined ? undefined : tokenKey(accessToken));
}

/**
 * Optional timing marks, filled in by the provider while a game screen is
 * diagnosing. They separate "waiting for this player's own request slot" from
 * "the Lichess request itself", which is the difference between a queueing
 * problem and a network one. Nothing is recorded during ordinary play.
 */
export interface CallMarks {
  /** T3b: the moment this call actually reached the network. */
  fetchStartedAt?: number;
  /** T4: the moment Lichess answered. */
  answeredAt?: number;
}

async function call(
  path: string,
  accessToken: string,
  init?: RequestInit,
  marks?: CallMarks,
): Promise<Response | null> {
  const key = tokenKey(accessToken);
  return sequence(key, async () => {
    // While this token's documented back-off runs, answer locally with the
    // same 429 the caller would have received. No fetch is issued, and no
    // automatic retry is attempted.
    if (rateLimitGate.isCoolingDown(key)) {
      return new Response(null, { status: 429 });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      if (marks) marks.fetchStartedAt = Date.now();
      const response = await fetch(`${LICHESS_ORIGIN}${path}`, {
        ...init,
        headers: {
          ...(init?.headers ?? {}),
          authorization: `Bearer ${accessToken}`,
          accept: "application/json",
        },
        signal: controller.signal,
      });
      rateLimitGate.noteStatus(response.status, key);
      return response;
    } catch {
      return null;
    } finally {
      if (marks) marks.answeredAt = Date.now();
      clearTimeout(timer);
    }
  });
}

export type BoardActionOutcome =
  { ok: true } | { ok: false; compatibility: BoardCompatibility; status: number };

async function post(
  path: string,
  accessToken: string,
  marks?: CallMarks,
): Promise<BoardActionOutcome> {
  const response = await call(path, accessToken, { method: "POST" }, marks);
  if (!response) return { ok: false, compatibility: "unknown", status: 502 };
  if (response.ok) {
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (payload && typeof payload["error"] === "string") {
      return { ok: false, compatibility: "not_your_game", status: 400 };
    }
    return { ok: true };
  }
  const body = await response.text().catch(() => "");
  return {
    ok: false,
    compatibility: boardCompatibility(response.status, body),
    status: response.status,
  };
}

/* -------------------------------------------------------------------------- */
/* Game discovery                                                              */
/* -------------------------------------------------------------------------- */

export interface OngoingGame {
  gameId: string;
  opponent: string | null;
  color: "white" | "black";
  isMyTurn: boolean;
  speed: string | null;
  /** Lichess reports the source tournament id for tournament games. */
  tournamentId: string | null;
  lastMove: string | null;
}

/**
 * The player's own ongoing games, straight from their own token.
 *
 * This is how a tournament game id becomes known to ChessManager: the browser
 * never supplies one. `GET /api/account/playing` is an official endpoint and
 * is read on demand (page open, or after the event stream says a game
 * started) — never in a polling loop.
 */
const ongoingCache = new Map<string, { at: number; games: OngoingGame[] }>();

/** Drops cached discovery for one player, e.g. when a game has just ended. */
export function invalidateOngoingGames(accessToken: string): void {
  ongoingCache.delete(tokenKey(accessToken));
}

export async function fetchOngoingGames(accessToken: string): Promise<OngoingGame[] | null> {
  // A page open can fan out into several authorization checks at once; without
  // this window each of them cost a separate serialized Lichess round-trip.
  const key = tokenKey(accessToken);
  const cached = ongoingCache.get(key);
  if (cached && Date.now() - cached.at < ONGOING_CACHE_MS) return cached.games;

  const response = await call("/api/account/playing?nb=30", accessToken);
  if (!response || !response.ok) return null;
  const payload = (await response.json().catch(() => null)) as { nowPlaying?: unknown } | null;
  const list = Array.isArray(payload?.nowPlaying) ? payload.nowPlaying : [];
  const games: OngoingGame[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const gameId = typeof row["gameId"] === "string" ? row["gameId"] : null;
    if (!gameId) continue;
    const opponent = row["opponent"] as Record<string, unknown> | undefined;
    // Arena games report `tournamentId`; Swiss games report `swissId`.
    const source =
      typeof row["tournamentId"] === "string"
        ? (row["tournamentId"] as string)
        : typeof row["swissId"] === "string"
          ? (row["swissId"] as string)
          : null;
    games.push({
      gameId,
      opponent: opponent && typeof opponent["username"] === "string" ? opponent["username"] : null,
      color: row["color"] === "black" ? "black" : "white",
      isMyTurn: row["isMyTurn"] === true,
      speed: typeof row["speed"] === "string" ? (row["speed"] as string) : null,
      tournamentId: source,
      lastMove: typeof row["lastMove"] === "string" ? (row["lastMove"] as string) : null,
    });
  }
  ongoingCache.set(key, { at: Date.now(), games });
  return games;
}

/* -------------------------------------------------------------------------- */
/* Stream                                                                      */
/* -------------------------------------------------------------------------- */

export interface BoardStreamOpen {
  ok: true;
  body: ReadableStream<Uint8Array>;
}
export interface BoardStreamRefused {
  ok: false;
  compatibility: BoardCompatibility;
  status: number;
}

/**
 * Opens the official ND-JSON game stream with the player's own token.
 *
 * The caller relays the body; the token never leaves this process. A refusal
 * is reported as a compatibility verdict — this is the Phase 6 decision gate
 * for "can a tournament game be driven through the Board API at all?".
 */
export async function openBoardStream(
  gameId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<BoardStreamOpen | BoardStreamRefused> {
  const paths = lichessBoardPaths(gameId);
  let response: Response;
  try {
    response = await fetch(`${LICHESS_ORIGIN}${paths.stream}`, {
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: "application/x-ndjson",
      },
      ...(signal ? { signal } : {}),
    });
  } catch {
    return { ok: false, compatibility: "unknown", status: 502 };
  }
  if (!response.ok || !response.body) {
    const body = await response.text().catch(() => "");
    return {
      ok: false,
      compatibility: boardCompatibility(response.status, body),
      status: response.status,
    };
  }
  return { ok: true, body: response.body };
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                     */
/* -------------------------------------------------------------------------- */

export function makeMove(gameId: string, uci: string, accessToken: string, marks?: CallMarks) {
  return post(lichessBoardPaths(gameId).move(uci), accessToken, marks);
}

export function resignGame(gameId: string, accessToken: string) {
  return post(lichessBoardPaths(gameId).resign, accessToken);
}

export function handleDraw(gameId: string, accept: boolean, accessToken: string) {
  const paths = lichessBoardPaths(gameId);
  return post(accept ? paths.drawYes : paths.drawNo, accessToken);
}
