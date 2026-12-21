// Phase 6 stabilization — streaming, clocks, Arena continuation and the
// ChessManager-native game UI.
//
// These tests pin the behaviour that real play exposed as broken: move lag,
// silent disconnects, no second Arena game, and a board that looked like
// Lichess. Pure functions are tested directly; architecture rules are pinned
// by reading the source, the same approach the existing Phase 6 suite uses.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  CONNECTION_LABELS,
  CONNECTION_STATES,
  RELAY_MAX_LIFETIME_MS,
  STREAM_STALL_TIMEOUT_MS,
  applyBoardEvent,
  countMoves,
  isConnectionHealthy,
  projectedClock,
  reconnectDelayMs,
  type LiveGameView,
} from "@/lib/online/board";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const hook = read("src/hooks/useLiveGameStream.ts");
const relay = read("src/routes/api/board/stream.$gameId.ts");
const panel = read("src/components/online/LiveGamePanel.tsx");
const boardUi = read("src/components/online/ChessBoardView.tsx");
const pieces = read("src/components/online/ChessPiece.tsx");
const clockUi = read("src/components/online/LiveClock.tsx");
const renewalHook = read("src/hooks/useArenaPairingRenewal.ts");
const provider = read("src/services/online/lichessBoardProvider.server.ts");
const authz = read("src/services/online/boardGame.server.ts");

const context = { gameId: "abcd1234", myLichessId: "alice" };

function gameFull(moves: string, wtime: number, btime: number) {
  return {
    type: "gameFull",
    id: "abcd1234",
    white: { id: "alice", name: "alice" },
    black: { id: "bob", name: "bob" },
    clock: { initial: 600_000, increment: 5_000 },
    state: { type: "gameState", moves, wtime, btime, status: "started" },
  };
}

/* -------------------------------------------------------------------------- */
/* 1 — One stream, controlled reconnect                                        */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — exactly one stream per game, with a controlled reconnect", () => {
  it("opens one stream and aborts it before any reconnect", () => {
    // A single controller for the whole effect: no second stream can exist.
    expect(hook.match(/new AbortController\(\)/g)).toHaveLength(1);
    expect(hook.match(/await fetch\(/g)).toHaveLength(1);
    expect(hook).toContain("controller.abort()");
  });

  it("never polls: no interval, no refetch timer, no Realtime transport", () => {
    for (const source of [hook, panel, relay]) {
      expect(source).not.toContain("setInterval");
      expect(source).not.toContain("refetchInterval");
      expect(source).not.toContain("supabase.channel");
      expect(source).not.toContain("postgres_changes");
    }
  });

  it("reconnects immediately once, then backs off under a cap", () => {
    expect(reconnectDelayMs(0)).toBe(0);
    expect(reconnectDelayMs(1)).toBe(500);
    expect(reconnectDelayMs(2)).toBe(1_000);
    expect(reconnectDelayMs(30)).toBe(15_000);
    // Monotonic, so a storm is impossible.
    for (let i = 1; i < 12; i += 1) {
      expect(reconnectDelayMs(i)).toBeGreaterThanOrEqual(reconnectDelayMs(i - 1));
    }
  });

  it("detects a hung stream instead of sitting on a frozen board", () => {
    expect(hook).toContain("STREAM_STALL_TIMEOUT_MS");
    expect(hook).toContain('throw new Error("stalled")');
    expect(STREAM_STALL_TIMEOUT_MS).toBeGreaterThan(5_000);
    expect(STREAM_STALL_TIMEOUT_MS).toBeLessThanOrEqual(30_000);
  });

  it("stops reconnecting when the game is finished", () => {
    expect(hook).toContain("viewRef.current?.finished");
    expect(hook).toContain('setConnection("closed")');
  });

  it("stops everything when the player leaves the screen", () => {
    expect(hook).toContain("cancelled = true");
    expect(hook).toContain("if (timer) clearTimeout(timer)");
  });

  it("keeps the game on screen during a temporary loss", () => {
    expect(CONNECTION_STATES).toContain("disconnected");
    expect(CONNECTION_LABELS.disconnected).toBe("Connection interrupted. Reconnecting…");
    expect(isConnectionHealthy("live")).toBe(true);
    expect(isConnectionHealthy("disconnected")).toBe(false);
    expect(hook).toContain('setConnection(attempt === 0 ? "disconnected" : "reconnecting")');
  });

  it("closes the relayed stream itself before the platform can kill it", () => {
    expect(relay).toContain("RELAY_MAX_LIFETIME_MS");
    expect(relay).toContain("boundedLifetime");
    expect(relay).toContain("reader.cancel()");
    expect(RELAY_MAX_LIFETIME_MS).toBeGreaterThan(60_000);
    expect(RELAY_MAX_LIFETIME_MS).toBeLessThanOrEqual(270_000);
  });
});

/* -------------------------------------------------------------------------- */
/* 2 — Moves: server-side, ordered, never duplicated                           */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — moves stay server-controlled and correctly ordered", () => {
  it("submits moves through an authenticated server function only", () => {
    expect(panel).toContain("useServerFn(submitMove)");
    expect(panel).not.toContain("lichess.org/api");
    expect(hook).not.toContain("lichess.org");
  });

  it("blocks a second submission while one is in flight", () => {
    expect(panel).toContain("moveMut.isPending");
    expect(panel).toContain("pendingMove === null");
  });

  it("ignores a stale event that would rewind the board after a reconnect", () => {
    const first = applyBoardEvent(null, gameFull("e2e4 e7e5", 600_000, 600_000), context)!;
    const ahead = applyBoardEvent(
      first,
      {
        type: "gameState",
        moves: "e2e4 e7e5 g1f3",
        wtime: 598_000,
        btime: 600_000,
        status: "started",
      },
      context,
    )!;
    const stale = applyBoardEvent(
      ahead,
      { type: "gameState", moves: "e2e4 e7e5", wtime: 600_000, btime: 600_000, status: "started" },
      context,
    )!;
    expect(stale).toBe(ahead);
    expect(countMoves(stale.moves)).toBe(3);
  });

  it("still accepts a final state that ends the game", () => {
    const first = applyBoardEvent(null, gameFull("e2e4 e7e5", 600_000, 600_000), context)!;
    const over = applyBoardEvent(
      first,
      { type: "gameState", moves: "e2e4 e7e5", status: "resign", winner: "white" },
      context,
    )!;
    expect(over.finished).toBe(true);
    expect(over.winner).toBe("white");
  });

  it("replays gameFull on reconnect without duplicating a move", () => {
    const once = applyBoardEvent(null, gameFull("e2e4 e7e5", 600_000, 600_000), context)!;
    const twice = applyBoardEvent(once, gameFull("e2e4 e7e5", 600_000, 600_000), context)!;
    expect(twice.moves).toBe(once.moves);
    expect(twice.clockAt).toBe(once.clockAt);
  });
});

/* -------------------------------------------------------------------------- */
/* 3 — Clocks: Lichess authoritative, display smooth                           */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — clocks come from Lichess and never drift on their own", () => {
  const base = (moves: string, w: number, b: number, now: number): LiveGameView =>
    applyBoardEvent(null, gameFull(moves, w, b), { ...context, now })!;

  it("takes the figures straight from the stream", () => {
    const view = base("e2e4 e7e5", 300_000, 290_000, 1_000);
    expect(view.clock?.whiteMs).toBe(300_000);
    expect(view.clock?.blackMs).toBe(290_000);
    expect(view.clockAt).toBe(1_000);
  });

  it("counts down only the side to move, only between updates", () => {
    const view = base("e2e4 e7e5", 300_000, 290_000, 1_000);
    const shown = projectedClock(view, 4_000);
    expect(shown.whiteMs).toBe(297_000);
    expect(shown.blackMs).toBe(290_000);
  });

  it("does not run the clock before both players have moved", () => {
    const view = base("", 600_000, 600_000, 1_000);
    expect(projectedClock(view, 60_000)).toEqual({ whiteMs: 600_000, blackMs: 600_000 });
  });

  it("freezes on a finished game", () => {
    const started = base("e2e4 e7e5", 300_000, 290_000, 1_000);
    const over = applyBoardEvent(
      started,
      { type: "gameState", moves: "e2e4 e7e5", wtime: 299_000, btime: 290_000, status: "mate" },
      { ...context, now: 2_000 },
    )!;
    expect(projectedClock(over, 999_000)).toEqual({ whiteMs: 299_000, blackMs: 290_000 });
  });

  it("reconciles with the authoritative state after a reconnect, without jumping", () => {
    const view = base("e2e4 e7e5", 300_000, 290_000, 1_000);
    // Stream drops; the UI keeps counting locally.
    expect(projectedClock(view, 11_000).whiteMs).toBe(290_000);
    // Reconnect replays gameFull with the real figure — the display follows it.
    const restored = applyBoardEvent(view, gameFull("e2e4 e7e5", 288_400, 290_000), {
      ...context,
      now: 11_000,
    })!;
    expect(projectedClock(restored, 11_000).whiteMs).toBe(288_400);
  });

  it("never invents time: the ticking lives in the display component only", () => {
    expect(clockUi).toContain("projectedClock");
    expect(panel).not.toContain("setInterval");
    expect(provider).not.toContain("wtime");
  });
});

/* -------------------------------------------------------------------------- */
/* 4 — Arena lifecycle: game 1 → finished → game 2                             */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — the Arena keeps pairing the player without Lichess", () => {
  it("re-arms the pairing intent once a game finishes", () => {
    expect(panel).toContain("!handle.gameId || finished");
    expect(panel).toContain("restartKey: finished && handle?.gameId ? `after:${handle.gameId}`");
    expect(renewalHook).toContain("restartKey");
    expect(renewalHook).toContain("[tournamentId, enabled, restartKey]");
  });

  it("asks the server for the next game exactly once per finished game", () => {
    expect(panel).toContain("releasedFor.current === handle.gameId");
    expect(panel).toContain("setTimeout(() => void query.refetch()");
  });

  it("never spams join: one timer, one in-flight tick, server cadence", () => {
    expect(renewalHook).not.toContain("setInterval");
    expect(renewalHook).toContain("result.nextRenewalInMs");
    expect(renewalHook.match(/setTimeout\(/g)).toHaveLength(1);
  });

  it("tells the player what is happening between games", () => {
    expect(panel).toContain("GAME_LABELS.preparingNext");
    expect(panel).toContain("GAME_LABELS.preparingNextHint");
    // No control anywhere tells the player to go and join on Lichess.
    expect(panel).not.toContain("GAME_LABELS.openOnLichess");
  });
});

/* -------------------------------------------------------------------------- */
/* 5 — Performance                                                             */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — the lag fixes stay in place", () => {
  it("serializes Lichess calls per player token, not globally", () => {
    expect(provider).toContain("const queues = new Map<string, Promise<unknown>>()");
    expect(provider).toContain("tokenKey(accessToken)");
    expect(provider).not.toMatch(/let queue: Promise<unknown>/);
  });

  it("does not re-ask Lichess who owns the game on every single move", () => {
    expect(authz).toContain("VERIFIED_TTL_MS");
    expect(authz).toContain("verified.set");
    // The check itself is unchanged for an unknown id.
    expect(authz).toContain("findTournamentGame(player)");
    expect(authz).toContain("GAME_MESSAGES.notPlaying");
  });

  it("collapses duplicate game-discovery reads", () => {
    expect(provider).toContain("ONGOING_CACHE_MS");
    expect(provider).toContain("ongoingCache");
  });

  it("keeps clock ticks away from the board and the move list", () => {
    expect(boardUi).toContain("memo(function ChessBoardView");
    expect(read("src/components/online/MoveList.tsx")).toContain("memo(function MoveList");
    expect(clockUi).toContain("memo(function LiveClock");
  });

  it("re-renders only on a genuinely new view", () => {
    expect(hook).toContain("if (next === viewRef.current) return");
  });
});

/* -------------------------------------------------------------------------- */
/* 6 — A ChessManager game, not a Lichess one                                  */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — the game page is ChessManager's own", () => {
  it("uses ChessManager board tokens, not a copied Lichess palette", () => {
    expect(boardUi).toContain("bg-board-light");
    expect(boardUi).toContain("bg-board-dark");
    const css = read("src/styles.css");
    expect(css).toContain("--board-light");
    expect(css).toContain("--board-accent");
  });

  it("ships its own piece set with no Lichess asset", () => {
    expect(pieces).toContain("svg");
    expect(pieces).not.toContain("lichess");
    expect(pieces).not.toContain("cburnett");
    expect(boardUi).not.toContain("♟");
  });

  it("embeds nothing from lichess.org and never sends the player there to play", () => {
    expect(panel).not.toContain("iframe");
    expect(panel).not.toContain("lichessGameUrl");
    expect(panel).not.toContain("openOnLichess");
  });

  it("keeps every required control", () => {
    expect(panel).toContain("GAME_LABELS.resign");
    expect(panel).toContain("GAME_LABELS.offerDraw");
    expect(panel).toContain("MoveList");
    expect(panel).toContain("LiveClock");
    expect(panel).toContain("ChessBoardView");
    expect(panel).toContain("ConnectionDot");
  });

  it("lays out mobile-first: opponent, board, player, then actions", () => {
    const opponentRow = panel.indexOf("name={theirName}");
    const board = panel.indexOf("<ChessBoardView");
    const playerRow = panel.indexOf("name={myName}");
    expect(opponentRow).toBeGreaterThan(-1);
    expect(opponentRow).toBeLessThan(board);
    expect(board).toBeLessThan(playerRow);
    expect(panel).toContain("lg:grid-cols-");
    expect(panel).toContain("lg:hidden");
  });

  it("stays inside Phase 6: no analytics, spectators or broadcast", () => {
    for (const word of ["spectator", "broadcast", "analytics", "engine", "evaluation"]) {
      expect(panel.toLowerCase()).not.toContain(word);
    }
  });
});
