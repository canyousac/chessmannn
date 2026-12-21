// Online Tournaments, Phase 6 — live game server functions (proof of concept).
//
// Authorization: every function is `requireSupabaseAuth` and acts ONLY on the
// caller's own account. The browser supplies the ChessManager tournament id
// (and, for actions, the game id it is currently showing); the provider, the
// external tournament, the participation record and the Lichess token are all
// resolved server-side, and the game id is re-verified against the caller's
// own ongoing games before any action reaches Lichess.
//
// Tokens never appear in a response. Raw provider payloads never appear in a
// response. Move transport is the official Board API — there is no polling
// loop and no Realtime channel here.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import {
  BOARD_COMPATIBILITY_LABELS,
  GAME_MESSAGES,
  isLichessGameId,
  isUciMove,
  type BoardCompatibility,
  type MoveServerTimings,
} from "@/lib/online/board";

const tournamentInput = (input: { tournamentId: string }) => {
  if (!input || typeof input.tournamentId !== "string" || !input.tournamentId) {
    throw serverError("A tournament is required.", 400);
  }
  return { tournamentId: input.tournamentId };
};

const gameInput = (input: { tournamentId: string; gameId: string }) => {
  const base = tournamentInput(input);
  if (!isLichessGameId(input?.gameId)) throw serverError(GAME_MESSAGES.notPlaying, 400);
  return { ...base, gameId: input.gameId };
};

/* -------------------------------------------------------------------------- */
/* Read                                                                        */
/* -------------------------------------------------------------------------- */

/** Safe projection for the game screen. No token, no provider payload. */
export interface LiveGameHandle {
  tournamentId: string;
  boardAuthorized: boolean;
  lichessUsername: string;
  lichessUserId: string;
  /** null when Lichess has not paired this player yet. */
  gameId: string | null;
  opponent: string | null;
  color: "white" | "black" | null;
  speed: string | null;
}

/**
 * Finds the caller's current game in this tournament.
 *
 * Called when the game screen opens and after the stream ends — never in a
 * loop. This is the only place a Lichess game id enters ChessManager, and it
 * comes from the player's own account, not from the browser.
 */
export const getLiveGame = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ data, context }): Promise<LiveGameHandle> => {
    const { authorizePlayer, findTournamentGame } =
      await import("@/services/online/boardGame.server");
    const player = await authorizePlayer(context.supabase, context.userId, data.tournamentId);
    const base = {
      tournamentId: player.tournamentId,
      boardAuthorized: player.boardAuthorized,
      lichessUsername: player.lichessUsername,
      lichessUserId: player.lichessUserId,
    };
    const game = await findTournamentGame(player);
    return {
      ...base,
      gameId: game?.gameId ?? null,
      opponent: game?.opponent ?? null,
      color: game?.color ?? null,
      speed: game?.speed ?? null,
    };
  });

/* -------------------------------------------------------------------------- */
/* Permission                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Starts the separate `board:play` authorization.
 *
 * `tournament:write` is kept in the same consent when the player still needs
 * it for participation (re-authorizing replaces the token). Team permission is
 * never added here: an Arena player is never asked for `team:write`.
 */
export const startBoardAuthorization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ context }): Promise<{ authorizeUrl: string }> => {
    const { boardScopeParam } = await import("@/lib/online/board");
    const { buildLichessAuthorizeUrl } = await import("@/lib/lichess/oauth");
    const {
      createOAuthState,
      createPkcePair,
      lichessClientId,
      lichessRedirectUri,
      purgeExpiredAuthorizations,
      savePendingAuthorization,
    } = await import("@/services/lichess/lichess.server");

    void purgeExpiredAuthorizations();

    const redirectUri = lichessRedirectUri();
    const state = createOAuthState("board");
    const { verifier, challenge } = await createPkcePair();
    await savePendingAuthorization({
      state,
      profileId: context.userId,
      codeVerifier: verifier,
      redirectUri,
    });

    return {
      authorizeUrl: buildLichessAuthorizeUrl({
        clientId: lichessClientId(),
        redirectUri,
        state,
        codeChallenge: challenge,
        scope: boardScopeParam({ needsTournamentWrite: true }),
      }),
    };
  });

/* -------------------------------------------------------------------------- */
/* Compatibility probe (the Phase 6 decision gate)                             */
/* -------------------------------------------------------------------------- */

export interface BoardCompatibilityReport {
  gameId: string | null;
  compatibility: BoardCompatibility;
  status: number;
  message: string;
}

/**
 * Opens the Board API stream for the caller's current tournament game just
 * long enough to record whether Lichess accepts it, then closes it.
 *
 * This is the honest answer to "are Arena/Swiss games Board-API playable?" —
 * it is measured, never assumed, and the verdict is what Lichess replied.
 */
export const probeBoardCompatibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ data, context }): Promise<BoardCompatibilityReport> => {
    const { authorizePlayer, findTournamentGame } =
      await import("@/services/online/boardGame.server");
    const { openBoardStream } = await import("@/services/online/lichessBoardProvider.server");
    const player = await authorizePlayer(context.supabase, context.userId, data.tournamentId);
    if (!player.boardAuthorized) {
      return {
        gameId: null,
        compatibility: "not_authorized",
        status: 401,
        message: BOARD_COMPATIBILITY_LABELS.not_authorized,
      };
    }
    const game = await findTournamentGame(player);
    if (!game) throw serverError(GAME_MESSAGES.notPlaying, 404);

    const controller = new AbortController();
    const opened = await openBoardStream(game.gameId, player.accessToken, controller.signal);
    if (!opened.ok) {
      return {
        gameId: game.gameId,
        compatibility: opened.compatibility,
        status: opened.status,
        message: BOARD_COMPATIBILITY_LABELS[opened.compatibility],
      };
    }
    controller.abort();
    return {
      gameId: game.gameId,
      compatibility: "compatible",
      status: 200,
      message: BOARD_COMPATIBILITY_LABELS.compatible,
    };
  });

/* -------------------------------------------------------------------------- */
/* Actions                                                                     */
/* -------------------------------------------------------------------------- */

export interface GameActionResult {
  ok: true;
  message: string;
  /** Only present when the game screen asked for diagnostics. */
  timings?: MoveServerTimings;
}

/** Timing marks filled in while diagnosing. Never affects the checks below. */
interface AuthorizeMarks {
  /** T2b: permission work started. */
  startedAt?: number;
  /** T2d: the caller owns this game in this tournament. */
  authorizedAt?: number;
  /** True when the remembered participation context was reused. */
  cached?: boolean;
  /** How old the reused context was. */
  ageMs?: number;
  /** Why it could not be reused. */
  missReason?: "cold" | "expired" | "none";
  /** Database round trips the check cost. */
  dbRoundTrips?: number;
  /** Time spent in the database. */
  dbMs?: number;
  /** Which read path served it. */
  dbPath?: "single_rpc" | "separate_reads";
}

async function withGame<T>(
  supabase: Parameters<typeof import("@/services/online/boardGame.server").authorizePlayer>[0],
  userId: string,
  tournamentId: string,
  gameId: string,
  run: (token: string) => Promise<T>,
  marks?: AuthorizeMarks,
): Promise<T> {
  const { authorizePlayer, authorizeGame } = await import("@/services/online/boardGame.server");
  if (marks) marks.startedAt = Date.now();
  const contextMarks: import("@/services/online/boardGame.server").AuthorizeContextMarks = {};
  const player = await authorizePlayer(supabase, userId, tournamentId, contextMarks);
  if (marks) {
    marks.cached = contextMarks.cached === true;
    marks.ageMs = contextMarks.ageMs ?? 0;
    marks.missReason = contextMarks.missReason ?? "none";
    marks.dbRoundTrips = contextMarks.dbRoundTrips ?? 0;
    marks.dbMs = contextMarks.dbMs ?? 0;
    marks.dbPath = contextMarks.dbPath;
  }
  if (!player.boardAuthorized) throw serverError(GAME_MESSAGES.notAuthorized, 403);
  await authorizeGame(player, gameId);
  if (marks) marks.authorizedAt = Date.now();
  return run(player.accessToken);
}

/**
 * The server's own clock, for the diagnostics panel only.
 *
 * The browser calls this a handful of times before a measured game so it can
 * work out how far the two clocks differ, and then report the "our server to
 * your browser" stretch as an estimate with a stated margin instead of the
 * meaningless (sometimes negative) difference of two unsynchronised clocks.
 * It returns a timestamp and nothing else.
 */
export const getServerClock = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<{ serverAt: number }> => ({ serverAt: Date.now() }));

/**
 * Cold-start marker.
 *
 * Set on the first request a server instance ever handles, so a diagnosing
 * game screen can say whether a slow move was the first one on a freshly
 * started function or a steady-state cost. Deliberately not read at module
 * scope: the hosting runtime forbids work there.
 */
let bootedAt: number | null = null;

function runtimeRegion(): string | null {
  const env = process.env;
  return env["VERCEL_REGION"] ?? env["AWS_REGION"] ?? env["FLY_REGION"] ?? null;
}

/** Submits ONE move, with the caller's own token, to the caller's own game. */
export const submitMove = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { tournamentId: string; gameId: string; uci: string; diag?: boolean }) => {
      const base = gameInput(input);
      if (!isUciMove(input?.uci)) throw serverError(GAME_MESSAGES.illegal, 400);
      return { ...base, uci: input.uci, diag: input?.diag === true };
    },
  )
  .handler(async ({ data, context }): Promise<GameActionResult> => {
    const coldStart = bootedAt === null;
    if (bootedAt === null) bootedAt = Date.now();
    const { instanceId, nextRequestOrdinal } = await import("@/services/online/instance.server");
    const instanceRequest = nextRequestOrdinal();

    // Authorization is unchanged and still runs before anything reaches
    // Lichess; the marks only record when each stage happened.
    const authorizeMarks: AuthorizeMarks = {};
    const callMarks: { fetchStartedAt?: number; answeredAt?: number } = {};
    let requestedAt = 0;

    await withGame(
      context.supabase,
      context.userId,
      data.tournamentId,
      data.gameId,
      async (token) => {
        const { makeMove } = await import("@/services/online/lichessBoardProvider.server");
        // T3: the Lichess request is about to be made.
        requestedAt = Date.now();
        const outcome = await makeMove(data.gameId, data.uci, token, callMarks);
        // Lichess is the only move validator. A refusal is reported plainly;
        // the stream still carries the authoritative position either way, so a
        // duplicate submission cannot desynchronise the board.
        if (!outcome.ok) throw serverError(GAME_MESSAGES.moveRejected, 400);
      },
      data.diag ? authorizeMarks : undefined,
    );

    if (!data.diag) return { ok: true as const, message: "" };

    const auth = context.authTiming;
    // T4: Lichess has answered.
    const answeredAt = callMarks.answeredAt ?? Date.now();
    const fetchStartedAt = callMarks.fetchStartedAt ?? requestedAt;
    const startedAt = authorizeMarks.startedAt ?? auth.receivedAt;
    const authorizedAt = authorizeMarks.authorizedAt ?? startedAt;
    const reused = authorizeMarks.cached === true;
    return {
      ok: true as const,
      message: "",
      timings: {
        receivedAt: auth.receivedAt,
        authMs: auth.authMs,
        authCached: auth.cached,
        authLocal: auth.local,
        authorizeMs: authorizedAt - startedAt,
        authorizeCached: reused,
        authorizeAgeMs: authorizeMarks.ageMs ?? 0,
        authorizeMiss: authorizeMarks.missReason ?? "none",
        dbRoundTrips: authorizeMarks.dbRoundTrips ?? 0,
        dbMs: authorizeMarks.dbMs ?? 0,
        dbPath: reused ? "cached" : (authorizeMarks.dbPath ?? "separate_reads"),
        setupMs: requestedAt - authorizedAt,
        queueMs: fetchStartedAt - requestedAt,
        lichessMs: answeredAt - fetchStartedAt,
        totalMs: answeredAt - auth.receivedAt,
        region: runtimeRegion(),
        coldStart,
        instanceId: instanceId(),
        instanceRequest,
      },
    };
  });

export const resignLiveGame = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(gameInput)
  .handler(async ({ data, context }): Promise<GameActionResult> => {
    return withGame(
      context.supabase,
      context.userId,
      data.tournamentId,
      data.gameId,
      async (token) => {
        const { resignGame } = await import("@/services/online/lichessBoardProvider.server");
        const outcome = await resignGame(data.gameId, token);
        if (!outcome.ok) throw serverError(GAME_MESSAGES.resignFailed, 502);
        return { ok: true as const, message: GAME_MESSAGES.resigned };
      },
    );
  });

export const respondToDraw = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tournamentId: string; gameId: string; accept: boolean }) => ({
    ...gameInput(input),
    accept: input?.accept === true,
  }))
  .handler(async ({ data, context }): Promise<GameActionResult> => {
    return withGame(
      context.supabase,
      context.userId,
      data.tournamentId,
      data.gameId,
      async (token) => {
        const { handleDraw } = await import("@/services/online/lichessBoardProvider.server");
        const outcome = await handleDraw(data.gameId, data.accept, token);
        if (!outcome.ok) throw serverError(GAME_MESSAGES.drawFailed, 502);
        return {
          ok: true as const,
          message: data.accept ? GAME_MESSAGES.drawOffered : GAME_MESSAGES.drawDeclined,
        };
      },
    );
  });
