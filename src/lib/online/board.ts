// Online Tournaments, Phase 6 — pure Board API rules (proof of concept).
//
// Browser-safe on purpose: the POC game screen imports the copy, the state
// reducer and the move validation rules from here. It holds no credentials,
// performs no I/O and never touches a token.
//
// Official endpoints this phase talks to (https://lichess-org.github.io/api/,
// https://lichess.org/page/eboards):
//   GET  /api/board/game/stream/{gameId}      scope board:play  (ND-JSON)
//   POST /api/board/game/{gameId}/move/{move} scope board:play
//   POST /api/board/game/{gameId}/resign      scope board:play
//   POST /api/board/game/{gameId}/draw/{yes|no}
//   POST /api/board/game/{gameId}/abort
//   GET  /api/account/playing                 (game discovery)
//
// IMPORTANT (Phase 6 premise): the official documentation does NOT state that
// games created by an Arena or Swiss tournament can be driven through the
// Board API. Nothing in this module assumes it — `boardCompatibility()` exists
// precisely to record what Lichess actually answers for a tournament game.

import { parseScopes } from "@/lib/lichess/provisioning";

/* -------------------------------------------------------------------------- */
/* Scopes                                                                      */
/* -------------------------------------------------------------------------- */

/** Playing a game through ChessManager needs exactly one new grant. */
export const LICHESS_BOARD_SCOPES = ["board:play"] as const;
export const LICHESS_BOARD_SCOPE_PARAM = LICHESS_BOARD_SCOPES.join(" ");

/**
 * A re-authorization replaces the player's token, so a player who still needs
 * to join/withdraw keeps `tournament:write` in the same consent. Team
 * permission is never added here — an Arena player is never asked for it.
 */
export const LICHESS_BOARD_WITH_TOURNAMENT_SCOPES = ["board:play", "tournament:write"] as const;
export const LICHESS_BOARD_WITH_TOURNAMENT_SCOPE_PARAM =
  LICHESS_BOARD_WITH_TOURNAMENT_SCOPES.join(" ");

export function boardScopeParam(options?: { needsTournamentWrite?: boolean }): string {
  return options?.needsTournamentWrite === false
    ? LICHESS_BOARD_SCOPE_PARAM
    : LICHESS_BOARD_WITH_TOURNAMENT_SCOPE_PARAM;
}

/** True when the stored grant may stream and move on the player's behalf. */
export function hasBoardScope(raw: string | null | undefined): boolean {
  return parseScopes(raw).includes("board:play");
}

/* -------------------------------------------------------------------------- */
/* Game identity                                                               */
/* -------------------------------------------------------------------------- */

/** Lichess game ids are 8 url-safe characters; full ids only, never a path. */
export function isLichessGameId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9]{8}$/.test(value);
}

/** A UCI move: from/to squares plus an optional promotion piece. */
export function isUciMove(value: unknown): value is string {
  return typeof value === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(value);
}

export interface BoardEndpoints {
  stream: string;
  move: (uci: string) => string;
  resign: string;
  drawYes: string;
  drawNo: string;
  abort: string;
}

export function lichessBoardPaths(gameId: string): BoardEndpoints {
  const id = encodeURIComponent(gameId);
  const base = `/api/board/game/${id}`;
  return {
    stream: `/api/board/game/stream/${id}`,
    move: (uci: string) => `${base}/move/${encodeURIComponent(uci)}`,
    resign: `${base}/resign`,
    drawYes: `${base}/draw/yes`,
    drawNo: `${base}/draw/no`,
    abort: `${base}/abort`,
  };
}

export function lichessGameUrl(gameId: string): string {
  return `https://lichess.org/${gameId}`;
}

/* -------------------------------------------------------------------------- */
/* Board API compatibility verdict                                             */
/* -------------------------------------------------------------------------- */

export const BOARD_COMPATIBILITY = [
  /** The stream opened: tournament games ARE Board-API playable. */
  "compatible",
  /** The token does not carry board:play (or was rejected). */
  "not_authorized",
  /** Lichess refuses this game for this account. */
  "not_your_game",
  /** Lichess explicitly refuses Board API for this kind of game. */
  "not_supported",
  /** Provider unreachable / rate limited — no verdict. */
  "unknown",
] as const;
export type BoardCompatibility = (typeof BOARD_COMPATIBILITY)[number];

/**
 * Turns the raw Board API answer into the Phase 6 decision-gate verdict.
 *
 * Only `not_supported` is the architectural blocker; everything else is an
 * ordinary authorization or availability problem and must not be recorded as
 * "tournament games cannot be played".
 */
export function boardCompatibility(status: number, body?: string | null): BoardCompatibility {
  if (status === 200) return "compatible";
  const text = (body ?? "").toLowerCase();
  if (status === 401) return "not_authorized";
  if (status === 403) {
    return text.includes("board") || text.includes("tournament")
      ? "not_supported"
      : "not_your_game";
  }
  if (status === 400 || status === 404) {
    if (text.includes("not supported") || text.includes("cannot be played")) return "not_supported";
    return "not_your_game";
  }
  return "unknown";
}

export const BOARD_COMPATIBILITY_LABELS: Record<BoardCompatibility, string> = {
  compatible: "Tournament game is playable here.",
  not_authorized: "Allow ChessManager to play games on your Lichess account, then try again.",
  not_your_game: "This game doesn't belong to your Lichess account.",
  not_supported: "Lichess doesn't allow this tournament game to be played through ChessManager.",
  unknown: "We couldn't reach Lichess. Nothing was changed — try again shortly.",
};

/* -------------------------------------------------------------------------- */
/* ND-JSON stream parsing                                                      */
/* -------------------------------------------------------------------------- */

export interface BoardStreamClock {
  whiteMs: number;
  blackMs: number;
  whiteIncrementMs: number;
  blackIncrementMs: number;
}

export type GameSide = "white" | "black";

export interface LiveGameView {
  gameId: string;
  /** Space separated UCI moves as reported by Lichess. */
  moves: string;
  /**
   * When this view's authoritative clock was received, in `Date.now()` ms.
   *
   * Presentation only: the UI interpolates downwards from the Lichess figure
   * between events so the clock reads smoothly. Lichess stays authoritative —
   * every `gameState` replaces both the figure and this stamp.
   */
  clockAt: number;
  /** Position the moves start from; "startpos" for a normal game. */
  initialFen: string;
  status: string;
  /** "white" | "black" | null while the game is running. */
  winner: GameSide | null;
  turn: GameSide;
  finished: boolean;
  clock: BoardStreamClock | null;
  white: { name: string | null; rating: number | null };
  black: { name: string | null; rating: number | null };
  /** Which side the signed-in player is. */
  mySide: GameSide;
  /** Draw offers, as reported by the stream. */
  whiteDrawOffer: boolean;
  blackDrawOffer: boolean;
  speed: string | null;
  /**
   * Lichess' first-move abort deadline, in `Date.now()` ms, derived from the
   * stream's `expiration` ({ idleMillis, millisToMove }) when received. Null
   * when the latest Lichess state carries no expiration.
   */
  firstMoveDeadlineAt: number | null;
}

/** Statuses Lichess reports for a game that is no longer running. */
const FINISHED_STATUSES = new Set([
  "mate",
  "resign",
  "stalemate",
  "timeout",
  "draw",
  "outoftime",
  "cheat",
  "noStart",
  "unknownFinish",
  "variantEnd",
  "aborted",
]);

export function isFinishedStatus(status: string): boolean {
  return FINISHED_STATUSES.has(status);
}

/** Whose turn it is, from the move list only. Lichess stays authoritative. */
export function countMoves(moves: string): number {
  return moves.trim() ? moves.trim().split(/\s+/).length : 0;
}

export function sideToMove(moves: string): GameSide {
  return countMoves(moves) % 2 === 0 ? "white" : "black";
}

/**
 * Splits a streamed chunk into complete ND-JSON lines.
 *
 * Lichess sends keep-alive blank lines and may split a JSON object across two
 * chunks, so the incomplete tail is always carried over to the next call.
 */
export function parseNdjson(buffer: string, chunk: string): { events: unknown[]; rest: string } {
  const combined = buffer + chunk;
  const parts = combined.split("\n");
  const rest = parts.pop() ?? "";
  const events: unknown[] = [];
  for (const line of parts) {
    const trimmed = line.trim();
    if (!trimmed) continue; // keep-alive
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // A malformed line is never a game state; it is dropped, not guessed.
    }
  }
  return { events, rest };
}

function clockOf(state: Record<string, unknown>): BoardStreamClock | null {
  const white = state["wtime"];
  const black = state["btime"];
  if (typeof white !== "number" || typeof black !== "number") return null;
  return {
    whiteMs: white,
    blackMs: black,
    whiteIncrementMs: typeof state["winc"] === "number" ? state["winc"] : 0,
    blackIncrementMs: typeof state["binc"] === "number" ? state["binc"] : 0,
  };
}

function deadlineOf(state: Record<string, unknown>, now: number): number | null {
  const exp = state["expiration"];
  if (!exp || typeof exp !== "object") return null;
  const rec = exp as Record<string, unknown>;
  const idle = rec["idleMillis"];
  const toMove = rec["millisToMove"];
  if (typeof idle !== "number" || typeof toMove !== "number") return null;
  return now + toMove - idle;
}

function playerOf(value: unknown): { name: string | null; rating: number | null } {
  if (!value || typeof value !== "object") return { name: null, rating: null };
  const record = value as Record<string, unknown>;
  const name =
    typeof record["name"] === "string"
      ? record["name"]
      : typeof record["id"] === "string"
        ? record["id"]
        : null;
  return { name, rating: typeof record["rating"] === "number" ? record["rating"] : null };
}

function winnerOf(value: unknown): GameSide | null {
  return value === "white" || value === "black" ? value : null;
}

function sameClock(a: BoardStreamClock | null, b: BoardStreamClock | null): boolean {
  if (a === null || b === null) return a === b;
  return a.whiteMs === b.whiteMs && a.blackMs === b.blackMs;
}

/**
 * When to stamp a clock as "received now".
 *
 * Only a genuinely new figure restarts local interpolation. A replayed
 * `gameFull` after a reconnect therefore produces exactly the same view as
 * before (no clock jump, no duplicated state).
 */
function stampedAt(previous: LiveGameView | null, next: BoardStreamClock | null, now: number) {
  return previous && sameClock(previous.clock, next) ? previous.clockAt : now;
}

/**
 * Folds one Board API event into the view.
 *
 * `gameFull` arrives first and carries the players and the current state;
 * every later `gameState` replaces the mutable part. Anything else (chat,
 * opponentGone) is ignored by the POC. Applying an event twice yields the same
 * view, so a reconnect that replays `gameFull` cannot duplicate a move.
 */
export function applyBoardEvent(
  previous: LiveGameView | null,
  event: unknown,
  context: { gameId: string; myLichessId: string; now?: number },
): LiveGameView | null {
  const now = context.now ?? Date.now();
  if (!event || typeof event !== "object") return previous;
  const payload = event as Record<string, unknown>;
  const type = payload["type"];

  if (type === "gameFull") {
    const whiteRaw = payload["white"];
    const whiteId =
      whiteRaw && typeof whiteRaw === "object"
        ? String((whiteRaw as Record<string, unknown>)["id"] ?? "").toLowerCase()
        : "";
    const state = (payload["state"] ?? {}) as Record<string, unknown>;
    const moves = typeof state["moves"] === "string" ? state["moves"] : "";
    const status = typeof state["status"] === "string" ? state["status"] : "started";
    const initialFen =
      typeof payload["initialFen"] === "string" ? (payload["initialFen"] as string) : "startpos";
    const clockSource = payload["clock"];
    const speed = typeof payload["speed"] === "string" ? (payload["speed"] as string) : null;
    const clock =
      clockOf(state) ??
      (clockSource && typeof clockSource === "object"
        ? {
            whiteMs: Number((clockSource as Record<string, unknown>)["initial"] ?? 0),
            blackMs: Number((clockSource as Record<string, unknown>)["initial"] ?? 0),
            whiteIncrementMs: Number((clockSource as Record<string, unknown>)["increment"] ?? 0),
            blackIncrementMs: Number((clockSource as Record<string, unknown>)["increment"] ?? 0),
          }
        : null);
    return {
      gameId: typeof payload["id"] === "string" ? (payload["id"] as string) : context.gameId,
      moves,
      initialFen,
      status,
      winner: winnerOf(state["winner"]),
      turn: sideToMove(moves),
      finished: isFinishedStatus(status),
      clock,
      clockAt: stampedAt(previous, clock, now),
      white: playerOf(payload["white"]),
      black: playerOf(payload["black"]),
      mySide: whiteId && whiteId === context.myLichessId.toLowerCase() ? "white" : "black",
      whiteDrawOffer: state["wdraw"] === true,
      blackDrawOffer: state["bdraw"] === true,
      speed,
      firstMoveDeadlineAt: deadlineOf(state, now),
    };
  }

  if (type === "gameState" && previous) {
    const moves =
      typeof payload["moves"] === "string" ? (payload["moves"] as string) : previous.moves;
    const status =
      typeof payload["status"] === "string" ? (payload["status"] as string) : previous.status;

    // Move ordering: a late or duplicated event that carries FEWER moves than
    // the view already holds is stale. Taking it would rewind the board, which
    // is exactly the "board jumped backwards" symptom after a reconnect.
    if (countMoves(moves) < countMoves(previous.moves) && !isFinishedStatus(status)) {
      return previous;
    }

    const clock = clockOf(payload) ?? previous.clock;
    return {
      ...previous,
      moves,
      status,
      winner: winnerOf(payload["winner"]),
      turn: sideToMove(moves),
      finished: isFinishedStatus(status),
      clock,
      clockAt: stampedAt(previous, clock, now),
      whiteDrawOffer: payload["wdraw"] === true,
      blackDrawOffer: payload["bdraw"] === true,
      firstMoveDeadlineAt: deadlineOf(payload, now),
    };
  }

  return previous;
}

export const FIRST_MOVE_LABEL = "Make your first move";

/**
 * Seconds left for the player's first move, or null when nothing should show.
 *
 * Displays only Lichess' own deadline and only while the signed-in player is
 * making the first move of the game (white, no moves yet, game running). Once
 * any move exists, the game finished, or Lichess stopped reporting an
 * expiration, it is hidden. Lichess alone decides whether the game aborts.
 */
export function firstMoveSecondsLeft(view: LiveGameView | null, now: number): number | null {
  if (!view || view.finished || view.firstMoveDeadlineAt === null) return null;
  if (countMoves(view.moves) !== 0 || view.mySide !== "white") return null;
  const ms = view.firstMoveDeadlineAt - now;
  return ms > 0 ? Math.ceil(ms / 1000) : null;
}

/** True when it is this player's move and the game is still running. */
export function canMove(view: LiveGameView | null): boolean {
  return Boolean(view && !view.finished && view.turn === view.mySide);
}

/* -------------------------------------------------------------------------- */
/* Clock presentation                                                          */
/* -------------------------------------------------------------------------- */

/**
 * The clock to DISPLAY right now.
 *
 * Lichess is the only authority: this never invents time, it only counts down
 * locally from the last authoritative figure for the side that is on move, and
 * every incoming `gameState` resets it. That is what stops the clock looking
 * frozen between events without ever letting the browser run its own clock.
 *
 * Like Lichess, the clock is not shown running until both players have moved.
 */
export function projectedClock(
  view: LiveGameView | null,
  now: number = Date.now(),
): { whiteMs: number | null; blackMs: number | null } {
  if (!view?.clock) return { whiteMs: null, blackMs: null };
  const { whiteMs, blackMs } = view.clock;
  const running = !view.finished && countMoves(view.moves) >= 2;
  if (!running) return { whiteMs, blackMs };
  const elapsed = Math.max(0, now - view.clockAt);
  return view.turn === "white"
    ? { whiteMs: Math.max(0, whiteMs - elapsed), blackMs }
    : { whiteMs, blackMs: Math.max(0, blackMs - elapsed) };
}

/** How often the presentation clock repaints. Presentation only. */
export const CLOCK_TICK_MS = 200;

/* -------------------------------------------------------------------------- */
/* Connection state                                                            */
/* -------------------------------------------------------------------------- */

/**
 * The stream lifecycle, as the player experiences it.
 *
 * `disconnected` is the important one: a temporary loss keeps the board, the
 * clocks and the move list on screen while the single stream is re-established.
 * `closed` now means only "deliberately stopped" — game over, or the player
 * left the screen.
 */
export const CONNECTION_STATES = [
  "connecting",
  "live",
  "disconnected",
  "reconnecting",
  "restored",
  "closed",
] as const;
export type ConnectionState = (typeof CONNECTION_STATES)[number];

export const CONNECTION_LABELS: Record<ConnectionState, string> = {
  connecting: "Connecting to game…",
  live: "Connected",
  disconnected: "Connection interrupted. Reconnecting…",
  reconnecting: "Connection interrupted. Reconnecting…",
  restored: "Connection restored.",
  closed: "Game finished",
};

/** True while the game is still being driven by a stream. */
export function isConnectionHealthy(state: ConnectionState): boolean {
  return state === "live" || state === "restored";
}

/**
 * Exponential backoff for stream reconnects, capped.
 *
 * Attempt 0 is deliberately immediate: the common case is the relay closing a
 * healthy stream at the end of its bounded lifetime, and making a player wait
 * a second for that would be a visible stall in a live game. Only repeated
 * failures back off.
 */
export function reconnectDelayMs(attempt: number): number {
  if (attempt <= 0) return 0;
  return Math.min(15_000, 500 * 2 ** (attempt - 1));
}

/**
 * How long the browser waits for ANY byte (Lichess sends keep-alive newlines
 * roughly every few seconds) before treating the stream as hung.
 *
 * A half-open connection never raises an error and never ends, so without this
 * watchdog the board silently freezes — the exact "it stopped updating but
 * still says Live" failure.
 */
export const STREAM_STALL_TIMEOUT_MS = 20_000;

/**
 * How long the relay holds one upstream Lichess stream before closing it
 * cleanly so the browser can reconnect on its own terms.
 *
 * Serverless platforms cap response duration; ending the response ourselves,
 * well inside that cap, turns an abrupt platform kill mid-game into a planned,
 * instant handover.
 */
export const RELAY_MAX_LIFETIME_MS = 240_000;

/* -------------------------------------------------------------------------- */
/* Move propagation measurement                                                */
/* -------------------------------------------------------------------------- */

/**
 * Opt-in latency measurement for the live move path.
 *
 * The Phase 6 latency work measured everything up to the Lichess move request
 * and found the server path warm at roughly half a second, yet real play still
 * showed two to three seconds before the opponent saw the move. The missing
 * time is therefore AFTER the move request — somewhere between Lichess
 * emitting the event and the opponent's board repainting — and that stretch
 * crosses a hosting edge, so it can only be measured in the real deployment,
 * not on a developer machine.
 *
 * Adding `?diag=1` to the game screen turns on timestamping for that stretch.
 * It is deliberately off by default: the ordinary move path must carry no
 * measurement work at all.
 */
export const STREAM_DIAG_PARAM = "diag";

/**
 * The line the relay appends after an upstream chunk while diagnosing.
 *
 * It is a normal ND-JSON line of a type the reducer does not know, so it folds
 * to the same view and can never affect the board. It carries a timestamp and
 * nothing else — no identity, no game id, no provider payload, no token.
 */
export const RELAY_STAMP_TYPE = "cmRelayStamp";

export interface RelayStamp {
  type: typeof RELAY_STAMP_TYPE;
  /** T5, server clock: the chunk arrived from Lichess. */
  readAt: number;
  /** T6, server clock: the chunk was handed to the response body. */
  relayAt: number;
}

export function isRelayStamp(event: unknown): event is RelayStamp {
  return (
    Boolean(event) &&
    typeof event === "object" &&
    (event as Record<string, unknown>)["type"] === RELAY_STAMP_TYPE &&
    typeof (event as Record<string, unknown>)["relayAt"] === "number"
  );
}

export function relayStampLine(readAt: number, relayAt: number): string {
  return `${JSON.stringify({ type: RELAY_STAMP_TYPE, readAt, relayAt })}\n`;
}

/**
 * One opponent move, measured from Lichess reaching the relay to the repainted
 * board.
 *
 * `relayForwardMs` (T5 -> T6) is measured on the server's single clock and is
 * exact. `relayToBrowserMs` (T6 -> T7) compares two different clocks (server
 * and browser), so it is only meaningful as a change between moves in one
 * session, never as an absolute figure. Everything below it is measured on the
 * browser's single clock and is exact.
 */
export interface MoveLatencySample {
  /** Half-moves on the board after this event. Identifies the move. */
  ply: number;
  /** T5 -> T6: upstream chunk read to chunk written to the response. */
  relayForwardMs: number | null;
  /** T6 -> T7: relay wrote to browser received. Needs the relay stamp. */
  relayToBrowserMs: number | null;
  /** T7 -> T8: ND-JSON decoded and parsed. */
  parseMs: number;
  /** T8 -> T9: React state updated. */
  commitMs: number;
  /** T9 -> T10: board visibly repainted. */
  paintMs: number;
  /** T7 -> T10: everything the browser is responsible for. */
  browserMs: number;
}

/**
 * What the server itself measured while handling one move request.
 *
 * Every figure is taken on the server's own clock, so the substages are exact;
 * only `receivedAt` is compared against the browser's clock (T1 -> T2) and
 * therefore carries the usual two-clock caveat.
 */
export interface MoveServerTimings {
  /** T2, server clock: the request entered our server. */
  receivedAt: number;
  /** T2 -> T2b: verifying the signed-in player. */
  authMs: number;
  /** True when the identity was already verified moments earlier. */
  authCached: boolean;
  /** True when the sign-in check needed no remote call at all. */
  authLocal: boolean;
  /** T2b -> T2d: tournament participation and game ownership. */
  authorizeMs: number;
  /** True when the participation context was reused instead of re-read. */
  authorizeCached: boolean;
  /** How old the reused permission context was, in milliseconds. */
  authorizeAgeMs: number;
  /** Why it could not be reused: never seen here, too old, or reused. */
  authorizeMiss: "cold" | "expired" | "none";
  /** Database round trips this permission check actually cost (0 when reused). */
  dbRoundTrips: number;
  /** Time spent in the database for this permission check. */
  dbMs: number;
  /** Which read path served it. */
  dbPath: "single_rpc" | "separate_reads" | "cached";

  /** T2d -> T3: preparing the Lichess request. */
  setupMs: number;
  /** T3 -> T3b: waiting for this player's own request slot. */
  queueMs: number;
  /** T3b -> T4: the Lichess request itself. */
  lichessMs: number;
  /** T2 -> T4: everything our server spent. */
  totalMs: number;
  /** Where the function ran, when the platform reports it. */
  region: string | null;
  /** True when this was the first request this server instance handled. */
  coldStart: boolean;
  /** Which server instance handled it; a random per-process label. */
  instanceId: string;
  /** How many requests that instance has handled so far. */
  instanceRequest: number;
}

/** The mover's own request, measured in the browser: T1 -> T4 plus our server. */
export interface MoveRequestSample {
  ply: number;
  /** Click to the move request being sent. */
  submitMs: number;
  /** Move request sent to ChessManager's answer (includes Lichess). */
  roundTripMs: number;
  /** T1 on the browser's clock, so T1 -> T2 can be read off the server mark. */
  sentAt: number;
  /** What the server measured inside that round trip, when diagnosing. */
  server: MoveServerTimings | null;
}

export interface LatencySummary {
  n: number;
  p50: number;
  p95: number;
  max: number;
}

/** p50/p95/max over a small sample. Returns zeros for an empty sample. */
export function summarize(values: readonly number[]): LatencySummary {
  const clean = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (clean.length === 0) return { n: 0, p50: 0, p95: 0, max: 0 };
  const at = (q: number) => clean[Math.min(clean.length - 1, Math.floor(clean.length * q))]!;
  return { n: clean.length, p50: at(0.5), p95: at(0.95), max: clean[clean.length - 1]! };
}

/** How many samples are kept in memory. A game screen is not a log store. */
export const LATENCY_SAMPLE_LIMIT = 60;

export function appendSample<T>(samples: readonly T[], sample: T): T[] {
  const next = [...samples, sample];
  return next.length > LATENCY_SAMPLE_LIMIT ? next.slice(next.length - LATENCY_SAMPLE_LIMIT) : next;
}

/* -------------------------------------------------------------------------- */
/* Copy                                                                        */
/* -------------------------------------------------------------------------- */

export const GAME_LABELS = {
  title: "Live game",
  opponent: "Opponent",
  you: "You",
  whiteClock: "White",
  blackClock: "Black",
  yourTurn: "Your move",
  theirTurn: "Opponent to move",
  resign: "Resign",
  offerDraw: "Offer draw",
  acceptDraw: "Accept draw",
  declineDraw: "Decline",
  drawOffered: "Draw offered",
  drawReceived: "Your opponent offered a draw.",
  result: "Result",
  waiting: "Waiting for your next game",
  waitingHint:
    "You're in the tournament. This page opens automatically when Lichess pairs you for a game.",
  notJoined: "Join the tournament from the lobby first.",
  permission: "Allow ChessManager to play your games on Lichess",
  permissionHint: "Playing needs a separate Lichess permission from joining.",
  authorize: "Allow ChessManager",
  backToLobby: "Back to lobby",
  openOnLichess: "Open on Lichess",
  moves: "Moves",
  /* Arena continuation: the player never leaves ChessManager between games. */
  preparingNext: "Preparing your next game…",
  preparingNextHint: "Stay here. We're putting you back in line for your next opponent.",
  gameOver: "Game over",
  gameStatus: "Game status",
  connecting: "Connecting to game…",
  unavailable: "Game connection unavailable. Please try again.",
  tryAgain: "Try again",
  round: "Round",
  playingWhite: "Playing White",
  playingBlack: "Playing Black",
  confirmResignTitle: "Resign this game?",
  confirmResignDescription: "Your opponent will win and this cannot be undone.",
  confirmResign: "Resign game",
  confirmDrawTitle: "Accept the draw?",
  confirmDrawDescription: "The game will end as a draw and this cannot be undone.",
  confirmDraw: "Accept draw",
} as const;

export const GAME_MESSAGES = {
  moveRejected: "Lichess didn't accept that move.",
  notYourTurn: "It's not your move.",
  illegal: "That move isn't legal in this position.",
  resigned: "You resigned the game.",
  drawOffered: "Draw offered.",
  drawDeclined: "Draw declined.",
  resignFailed: "We couldn't resign the game on Lichess. Try again.",
  drawFailed: "We couldn't send that to Lichess. Try again.",
  notPlaying: "You don't have a game running in this tournament right now.",
  notAuthorized: "Allow ChessManager to play your games on Lichess, then try again.",
  notParticipant: "You're not a participant in this tournament.",
  unavailable: "Lichess is temporarily unavailable. Nothing was changed — try again shortly.",
} as const;

/** Human wording for a finished game, from the player's own point of view. */
export function describeResult(view: LiveGameView): string {
  if (!view.finished) return "";
  if (view.status === "aborted") return "Game aborted.";
  if (!view.winner) return "Draw.";
  return view.winner === view.mySide ? "You won." : "You lost.";
}

/** Human wording for Lichess' authoritative termination status. */
export function describeTermination(status: string): string {
  const labels: Record<string, string> = {
    mate: "Checkmate",
    resign: "Resignation",
    stalemate: "Stalemate",
    timeout: "Time expired",
    outoftime: "Time expired",
    draw: "Draw agreed",
    cheat: "Game ended by the chess server",
    noStart: "Game did not start",
    unknownFinish: "Game finished",
    variantEnd: "Game finished",
    aborted: "Game aborted",
  };
  return labels[status] ?? "Game finished";
}
