import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  CONNECTION_LABELS,
  applyBoardEvent,
  describeResult,
  describeTermination,
  type ConnectionState,
} from "@/lib/online/board";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const panel = read("src/components/online/LiveGamePanel.tsx");
const board = read("src/components/online/ChessBoardView.tsx");
const clock = read("src/components/online/LiveClock.tsx");
const hook = read("src/hooks/useLiveGameStream.ts");
const route = read("src/routes/_authenticated/tournaments_.$slug.game.tsx");
const functions = read("src/services/online/boardGame.functions.ts");
const provider = read("src/services/online/lichessBoardProvider.server.ts");
const relay = read("src/routes/api/board/stream.$gameId.ts");
const boardRules = read("src/lib/online/board.ts");

const full = {
  type: "gameFull",
  id: "abcd1234",
  speed: "rapid",
  initialFen: "startpos",
  white: { id: "alice", name: "Alice", rating: 1600 },
  black: { id: "bob", name: "Bob", rating: 1580 },
  clock: { initial: 600_000, increment: 5_000 },
  state: { moves: "e2e4", status: "started", wtime: 598_000, btime: 600_000 },
};

describe("Phase 7 — native game experience", () => {
  it("A. shows tournament and round context in the route and panel", () => {
    expect(route).toContain("tournamentName={tournament.name}");
    expect(route).toContain("currentRound={tournament.current_round}");
    expect(panel).toContain("tournamentName");
    expect(panel).toContain("GAME_LABELS.round");
  });

  it("B. preserves player names, colors, turn and streamed game state", () => {
    const view = applyBoardEvent(null, full, { gameId: "abcd1234", myLichessId: "bob" });
    expect(view?.white.name).toBe("Alice");
    expect(view?.black.name).toBe("Bob");
    expect(view?.mySide).toBe("black");
    expect(view?.turn).toBe("black");
    expect(panel).toContain("GAME_LABELS.playingWhite");
    expect(panel).toContain("GAME_LABELS.playingBlack");
  });

  it("C. has plain connecting, connected, reconnecting, restored and unavailable states", () => {
    const expected: Record<ConnectionState, string> = {
      connecting: "Connecting to game…",
      live: "Connected",
      disconnected: "Connection interrupted. Reconnecting…",
      reconnecting: "Connection interrupted. Reconnecting…",
      restored: "Connection restored.",
      closed: "Game finished",
    };
    expect(CONNECTION_LABELS).toEqual(expected);
    expect(hook).toContain('setConnection("restored")');
    expect(panel).toContain("GAME_LABELS.unavailable");
    expect(panel).toContain('aria-live="polite"');
  });

  it("D. restores the authoritative full state after refresh or reconnect", () => {
    const first = applyBoardEvent(null, full, { gameId: "abcd1234", myLichessId: "alice" });
    const restored = applyBoardEvent(first, full, { gameId: "abcd1234", myLichessId: "alice" });
    expect(restored).toEqual(first);
    expect(hook).toContain("gameFull");
    expect(hook).toContain("retryKey");
  });

  it("E. presents the authoritative result and termination reason", () => {
    const active = applyBoardEvent(null, full, { gameId: "abcd1234", myLichessId: "alice" });
    const finished = applyBoardEvent(
      active,
      { type: "gameState", moves: "e2e4", status: "timeout", winner: "white" },
      { gameId: "abcd1234", myLichessId: "alice" },
    );
    expect(finished && describeResult(finished)).toBe("You won.");
    expect(describeTermination("timeout")).toBe("Time expired");
    expect(describeTermination("mate")).toBe("Checkmate");
    expect(panel).toContain("describeTermination(view.status)");
  });

  it("F/G/H. confirms destructive outcomes and locks duplicate actions", () => {
    expect(panel).toContain('confirmAction === "resign"');
    expect(panel).toContain('confirmAction === "accept-draw"');
    expect(panel).toContain("ConfirmDialog");
    expect(panel).toContain("anyActionPending");
    expect(panel).toContain("resignMut.isPending || drawMut.isPending");
    expect(panel).toContain("drawMut.mutate(false)");
  });

  it("I. keeps non-player and arbitrary-game checks on the server", () => {
    expect(functions).toContain("requireSupabaseAuth");
    expect(functions).toContain("await authorizeGame(player, gameId)");
    expect(relay).toContain("authorizePlayer");
    expect(relay).toContain("authorizeGame");
  });

  it("J. keeps the board constrained and actions touch-safe on mobile", () => {
    expect(panel).toContain("max-w-[min(100%,34rem)]");
    expect(panel).toContain("min-h-11");
    expect(panel).toContain("lg:grid-cols-");
    expect(board).toContain("aspect-square");
    expect(board).toContain("motion-reduce:transition-none");
    expect(clock).toContain("sr-only");
  });

  it("K. exposes no provider credential to browser-facing game code", () => {
    for (const source of [panel, board, clock, hook, route]) {
      expect(source).not.toContain("accessToken");
      expect(source).not.toContain("access_token_encrypted");
    }
    const handle = functions.match(/interface LiveGameHandle[\s\S]*?\n\}/)?.[0] ?? "";
    expect(handle).not.toContain("accessToken");
  });

  it("L. leaves the official Board API and single-stream behavior unchanged", () => {
    expect(boardRules).toContain("/api/board/game/");
    expect(hook.match(/await fetch\(/g)).toHaveLength(1);
    for (const source of [panel, hook, relay]) {
      expect(source).not.toContain("refetchInterval");
      expect(source).not.toContain("postgres_changes");
    }
  });
});
