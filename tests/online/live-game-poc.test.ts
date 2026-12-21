/**
 * Online Tournaments, Phase 6 — live game POC guards.
 *
 * These pin the promises of the phase: only official Board API endpoints, the
 * `board:play` grant asked for separately (and never `team:write` for Arena
 * gameplay), the Board API compatibility verdict measured rather than assumed,
 * ND-JSON stream folding that survives a reconnect, server-side game
 * authorization, and no polling / Realtime move transport anywhere.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  BOARD_COMPATIBILITY_LABELS,
  LICHESS_BOARD_SCOPES,
  LICHESS_BOARD_SCOPE_PARAM,
  LICHESS_BOARD_WITH_TOURNAMENT_SCOPE_PARAM,
  applyBoardEvent,
  boardCompatibility,
  boardScopeParam,
  canMove,
  describeResult,
  hasBoardScope,
  isFinishedStatus,
  isLichessGameId,
  isUciMove,
  lichessBoardPaths,
  parseNdjson,
  reconnectDelayMs,
  sideToMove,
} from "@/lib/online/board";
import { decodeOAuthStatePurpose, encodeOAuthState } from "@/lib/lichess/oauth";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const pure = read("src/lib/online/board.ts");
const provider = read("src/services/online/lichessBoardProvider.server.ts");
const authz = read("src/services/online/boardGame.server.ts");
const functions = read("src/services/online/boardGame.functions.ts");
const relay = read("src/routes/api/board/stream.$gameId.ts");
const hook = read("src/hooks/useLiveGameStream.ts");
const panel = read("src/components/online/LiveGamePanel.tsx");
const gameRoute = read("src/routes/_authenticated/tournaments_.$slug.game.tsx");
const lobbyUi = read("src/components/online/OnlineTournamentLobby.tsx");
const lobbyRoute = read("src/routes/_authenticated/tournaments_.$slug.lobby.tsx");

const GAME_ID = "abcd1234";

const gameFull = {
  type: "gameFull",
  id: GAME_ID,
  speed: "rapid",
  initialFen: "startpos",
  clock: { initial: 600_000, increment: 5_000 },
  white: { id: "alice", name: "alice", rating: 1600 },
  black: { id: "bob", name: "bob", rating: 1580 },
  state: { type: "gameState", moves: "", status: "started", wtime: 600_000, btime: 600_000 },
};

describe("Phase 6 — Board API scopes", () => {
  it("adds exactly one new grant for playing", () => {
    expect([...LICHESS_BOARD_SCOPES]).toEqual(["board:play"]);
    expect(LICHESS_BOARD_SCOPE_PARAM).toBe("board:play");
  });

  it("keeps tournament participation in the same consent, never team permission", () => {
    expect(LICHESS_BOARD_WITH_TOURNAMENT_SCOPE_PARAM).toBe("board:play tournament:write");
    expect(LICHESS_BOARD_WITH_TOURNAMENT_SCOPE_PARAM).not.toContain("team:write");
    expect(boardScopeParam()).toBe("board:play tournament:write");
    expect(boardScopeParam({ needsTournamentWrite: false })).toBe("board:play");
  });

  it("asks for no unrelated scopes anywhere in the gameplay path", () => {
    for (const source of [pure, functions, provider, authz, relay]) {
      expect(source).not.toContain("challenge:write");
      expect(source).not.toContain("bot:play");
      expect(source).not.toContain("email:read");
    }
    // Comments may explain the omission; no code may request it.
    expect(functions).not.toMatch(/"team:write"/);
  });

  it("reads the stored grant rather than assuming it", () => {
    expect(hasBoardScope("board:play tournament:write")).toBe(true);
    expect(hasBoardScope("tournament:write")).toBe(false);
    expect(hasBoardScope(null)).toBe(false);
  });

  it("routes the board consent through its own OAuth state purpose", () => {
    expect(decodeOAuthStatePurpose(encodeOAuthState("board", "nonce"))).toBe("board");
  });
});

describe("Phase 6 — official endpoints only", () => {
  it("uses the documented Board API paths", () => {
    const paths = lichessBoardPaths(GAME_ID);
    expect(paths.stream).toBe(`/api/board/game/stream/${GAME_ID}`);
    expect(paths.move("e2e4")).toBe(`/api/board/game/${GAME_ID}/move/e2e4`);
    expect(paths.resign).toBe(`/api/board/game/${GAME_ID}/resign`);
    expect(paths.drawYes).toBe(`/api/board/game/${GAME_ID}/draw/yes`);
    expect(paths.drawNo).toBe(`/api/board/game/${GAME_ID}/draw/no`);
    expect(paths.abort).toBe(`/api/board/game/${GAME_ID}/abort`);
  });

  it("talks to lichess.org through the API only — no scraping, no automation", () => {
    expect(provider).toContain("https://lichess.org");
    expect(provider).not.toMatch(/lichess\.org\/(login|tournament\/[^"]*\/join")/);
    expect(provider).not.toContain("puppeteer");
    expect(provider).not.toContain("playwright");
    expect(provider).not.toContain("cheerio");
    expect(provider).not.toContain("document.");
  });

  it("serializes short provider calls, as the Lichess API tips ask", () => {
    expect(provider).toContain("sequence(");
  });

  it("rejects anything that is not a full Lichess game id or a UCI move", () => {
    expect(isLichessGameId(GAME_ID)).toBe(true);
    expect(isLichessGameId(`${GAME_ID}xyz`)).toBe(false);
    expect(isLichessGameId("../../secret")).toBe(false);
    expect(isLichessGameId(null)).toBe(false);
    expect(isUciMove("e2e4")).toBe(true);
    expect(isUciMove("e7e8q")).toBe(true);
    expect(isUciMove("e2e4!!")).toBe(false);
    expect(isUciMove("resign")).toBe(false);
  });
});

describe("Phase 6 — tournament game compatibility is measured, not assumed", () => {
  it("only reports the architectural blocker when Lichess says so", () => {
    expect(boardCompatibility(200)).toBe("compatible");
    expect(boardCompatibility(401)).toBe("not_authorized");
    expect(boardCompatibility(403, "This game cannot be played with the Board API")).toBe(
      "not_supported",
    );
    expect(boardCompatibility(404, "not supported")).toBe("not_supported");
    expect(boardCompatibility(403, "no such game for you")).toBe("not_your_game");
    expect(boardCompatibility(404, "")).toBe("not_your_game");
    expect(boardCompatibility(429)).toBe("unknown");
    expect(boardCompatibility(500)).toBe("unknown");
  });

  it("has plain wording for every verdict", () => {
    for (const verdict of Object.keys(BOARD_COMPATIBILITY_LABELS)) {
      expect(
        BOARD_COMPATIBILITY_LABELS[verdict as keyof typeof BOARD_COMPATIBILITY_LABELS],
      ).not.toBe("");
    }
  });

  it("never hard-codes tournament games as playable", () => {
    expect(functions).toContain("probeBoardCompatibility");
    expect(pure).not.toMatch(/compatibility\s*=\s*"compatible"/);
  });
});

describe("Phase 6 — ND-JSON stream folding", () => {
  it("carries an incomplete tail over and ignores keep-alive lines", () => {
    const first = parseNdjson("", '{"type":"gameState","moves":"e2e4"}\n\n{"type":"game');
    expect(first.events).toHaveLength(1);
    const second = parseNdjson(first.rest, 'State","moves":"e2e4 e7e5"}\n');
    expect(second.events).toHaveLength(1);
    expect(second.rest).toBe("");
  });

  it("drops a malformed line instead of guessing a position", () => {
    expect(parseNdjson("", "not json\n").events).toHaveLength(0);
  });

  it("derives the side to move from the move list only", () => {
    expect(sideToMove("")).toBe("white");
    expect(sideToMove("e2e4")).toBe("black");
    expect(sideToMove("e2e4 e7e5")).toBe("white");
  });

  it("builds the view from gameFull and updates it from gameState", () => {
    const base = applyBoardEvent(null, gameFull, { gameId: GAME_ID, myLichessId: "bob" });
    expect(base).not.toBeNull();
    expect(base!.mySide).toBe("black");
    expect(base!.speed).toBe("rapid");
    expect(base!.clock?.whiteMs).toBe(600_000);
    expect(canMove(base)).toBe(false);

    const afterWhite = applyBoardEvent(
      base,
      { type: "gameState", moves: "e2e4", status: "started", wtime: 595_000, btime: 600_000 },
      { gameId: GAME_ID, myLichessId: "bob" },
    );
    expect(afterWhite!.turn).toBe("black");
    expect(canMove(afterWhite)).toBe(true);
  });

  it("is idempotent on reconnect, so no move is replayed or duplicated", () => {
    const once = applyBoardEvent(null, gameFull, { gameId: GAME_ID, myLichessId: "alice" });
    const twice = applyBoardEvent(once, gameFull, { gameId: GAME_ID, myLichessId: "alice" });
    expect(twice).toEqual(once);
  });

  it("ignores events the POC does not handle", () => {
    const base = applyBoardEvent(null, gameFull, { gameId: GAME_ID, myLichessId: "alice" });
    expect(
      applyBoardEvent(
        base,
        { type: "chatLine", text: "hi" },
        { gameId: GAME_ID, myLichessId: "alice" },
      ),
    ).toEqual(base);
  });

  it("reports the finished game from the player's own point of view", () => {
    const base = applyBoardEvent(null, gameFull, { gameId: GAME_ID, myLichessId: "alice" })!;
    const resigned = applyBoardEvent(
      base,
      { type: "gameState", moves: "e2e4 e7e5", status: "resign", winner: "white" },
      { gameId: GAME_ID, myLichessId: "alice" },
    )!;
    expect(isFinishedStatus("resign")).toBe(true);
    expect(resigned.finished).toBe(true);
    expect(describeResult(resigned)).toBe("You won.");
    expect(canMove(resigned)).toBe(false);
    expect(describeResult({ ...resigned, winner: null })).toBe("Draw.");
    expect(describeResult({ ...resigned, status: "aborted" })).toBe("Game aborted.");
  });

  it("backs off on reconnect instead of hammering the relay", () => {
    // The first attempt is immediate: the relay ends healthy streams on
    // purpose, and making a player wait for that would stall a live game.
    expect(reconnectDelayMs(0)).toBe(0);
    expect(reconnectDelayMs(1)).toBe(500);
    expect(reconnectDelayMs(3)).toBe(2_000);
    expect(reconnectDelayMs(20)).toBe(15_000);
  });
});

describe("Phase 6 — security", () => {
  it("keeps the Lichess token server-side", () => {
    expect(pure).not.toContain("accessToken");
    expect(hook).not.toContain("accessToken");
    expect(panel).not.toContain("accessToken");
    // The safe projection returned to the browser carries no token field.
    expect(functions).toMatch(/interface LiveGameHandle[\s\S]*?\}/);
    expect(functions.match(/interface LiveGameHandle[\s\S]*?\n\}/)![0]).not.toContain(
      "accessToken",
    );
  });

  it("re-verifies a browser-supplied game id against the caller's own games", () => {
    expect(authz).toContain("export async function authorizeGame");
    expect(authz).toContain("game.gameId !== gameId");
    expect(authz).toContain("fetchOngoingGames");
    // Every action goes through the shared authorization helper.
    for (const fn of ["submitMove", "resignLiveGame", "respondToDraw"]) {
      expect(functions).toContain(fn);
    }
    expect(functions.match(/withGame\(/g)?.length).toBeGreaterThanOrEqual(3);
    expect(functions).toContain("await authorizeGame(player, gameId)");
  });

  it("requires a session, participation and the board grant before relaying", () => {
    expect(relay).toContain("authorization");
    // Same sign-in rules as every server function, now via the shared check.
    expect(relay).toContain("verifyAccessToken(supabase, token, supabaseUrl)");
    expect(relay).toContain("authorizePlayer");
    expect(relay).toContain("authorizeGame");
    expect(relay).toContain("boardAuthorized");
    expect(relay).not.toContain("service_role");
    expect(relay).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("requires participation and a connected account before any gameplay", () => {
    expect(authz).toContain('facts.participantState !== "joined"');
    expect(authz).toContain('facts.connectionStatus !== "connected"');
  });

  it("authenticates every gameplay server function", () => {
    const middlewares = functions.match(/\.middleware\(\[requireSupabaseAuth\]\)/g) ?? [];
    const serverFns = functions.match(/createServerFn\(/g) ?? [];
    expect(middlewares.length).toBe(serverFns.length);
  });

  it("never leaks a raw provider payload to the browser", () => {
    expect(relay).toContain("opened.compatibility");
    expect(relay).not.toContain("response.text()");
  });
});

describe("Phase 6 — transport and scope of the POC", () => {
  it("uses the official stream, with no polling and no Realtime move transport", () => {
    for (const source of [hook, panel, functions, relay, provider]) {
      expect(source).not.toContain("setInterval");
      expect(source).not.toContain("refetchInterval");
      expect(source).not.toContain("supabase.channel");
      expect(source).not.toContain("postgres_changes");
    }
    expect(hook).toContain("/api/board/stream/");
    expect(hook).toContain("application/x-ndjson");
    expect(hook).not.toContain("WebSocket");
  });

  it("keeps the POC UI minimal — no engine, analysis, spectators or chat", () => {
    for (const source of [panel, gameRoute]) {
      expect(source).not.toContain("stockfish");
      expect(source).not.toContain("Analysis");
      expect(source).not.toContain("spectator");
      expect(source).not.toContain("Chat");
    }
  });

  it("shows players, clocks, turn, connection, resign, draw and result", () => {
    expect(panel).toContain("GAME_LABELS.resign");
    expect(panel).toContain("CONNECTION_LABELS");
    expect(panel).toContain("LiveClock");
    expect(panel).toContain("describeResult");
    expect(panel).toContain("ChessBoardView");
  });

  it("links the lobby to the game only after discovering the authenticated player's game", () => {
    expect(lobbyUi).toContain("assignedGame");
    expect(lobbyUi).toContain("shouldAutoEnterGame(currentGameId");
    expect(lobbyUi).toContain("/tournaments/$slug/game");
    expect(lobbyRoute).toContain("slug={slug}");
    // The link carries no game id: the server resolves the player's own game.
    expect(lobbyUi).not.toContain("params={{ slug, gameId");
    // Phase 6 correction: the single ambiguous "Waiting for your game" line was
    // replaced by explicit waiting stages (not started / waiting for opponent /
    // game found), still shown only while the player is genuinely joined.
    expect(lobbyUi).toContain("waitingStage(");
    expect(lobbyUi).toContain("WAITING_LABELS[stage]");
    // Pre-start wording now comes from the shared WAITING_DESCRIPTIONS table.
    expect(lobbyUi).toContain("WAITING_DESCRIPTIONS[stage]");
  });

  it("resolves the game id server-side, never from the link", () => {
    expect(gameRoute).not.toContain("gameId");
    expect(functions).toContain("findTournamentGame");
  });
});
