import { describe, expect, it } from "vitest";
import { ARENA_START_DELAY_MINUTES, buildArenaCreateBody } from "@/lib/lichess/provisioning";
import { formatCountdown, shouldAutoEnterGame, startCountdownMs } from "@/lib/online/pairing";
import { applyBoardEvent, firstMoveSecondsLeft } from "@/lib/online/board";

const ctx = { gameId: "abcd1234", myLichessId: "alice", now: 1_000_000 };
const full = (moves: string, expiration?: object, status = "started") => ({
  type: "gameFull",
  id: "abcd1234",
  white: { id: "alice" },
  black: { id: "bob" },
  clock: { initial: 600000, increment: 5000 },
  state: {
    type: "gameState",
    moves,
    wtime: 600000,
    btime: 600000,
    winc: 5000,
    binc: 5000,
    status,
    ...(expiration ? { expiration } : {}),
  },
});

describe("Arena start delay", () => {
  it("creates Arenas with the official waitMinutes=15", () => {
    const body = buildArenaCreateBody({
      name: "T",
      clockTime: 10,
      clockIncrement: 5,
      minutes: 60,
      rated: true,
    });
    expect(ARENA_START_DELAY_MINUTES).toBe(15);
    expect(body["waitMinutes"]).toBe("15");
    expect(body["minutes"]).toBe("60");
    expect(body["clockTime"]).toBe("10");
  });
});

describe("start countdown", () => {
  const startsAt = new Date(1_000_000 + 15 * 60_000).toISOString();
  it("shows remaining time before start and updates", () => {
    expect(formatCountdown(startCountdownMs("created", startsAt, 1_000_000)!)).toBe("15:00");
    expect(formatCountdown(startCountdownMs("created", startsAt, 1_001_000)!)).toBe("14:59");
  });
  it("reopen derives from absolute Lichess time", () => {
    expect(formatCountdown(startCountdownMs("created", startsAt, 1_000_000 + 10 * 60_000)!)).toBe(
      "5:00",
    );
  });
  it("disappears at start, when started, or finished", () => {
    expect(startCountdownMs("created", startsAt, 1_000_000 + 15 * 60_000)).toBeNull();
    expect(startCountdownMs("started", startsAt, 1_000_000)).toBeNull();
    expect(startCountdownMs("finished", startsAt, 1_000_000)).toBeNull();
    expect(startCountdownMs("created", null, 1_000_000)).toBeNull();
  });
  it("automatic game entry unchanged, next game opens", () => {
    expect(shouldAutoEnterGame("g1", new Set())).toBe(true);
    expect(shouldAutoEnterGame("g1", new Set(["g1"]))).toBe(false);
    expect(shouldAutoEnterGame("g2", new Set(["g1"]))).toBe(true);
  });
});

describe("first-move countdown", () => {
  const exp = { idleMillis: 2000, millisToMove: 22000 };
  it("shows Lichess deadline for white before any move", () => {
    const v = applyBoardEvent(null, full("", exp), ctx);
    expect(firstMoveSecondsLeft(v, 1_000_000)).toBe(20);
    expect(firstMoveSecondsLeft(v, 1_001_000)).toBe(19);
  });
  it("hides after the player's first move", () => {
    const v = applyBoardEvent(null, full("", exp), ctx);
    const next = applyBoardEvent(
      v,
      {
        type: "gameState",
        moves: "e2e4",
        wtime: 1,
        btime: 1,
        winc: 0,
        binc: 0,
        status: "started",
        expiration: exp,
      },
      ctx,
    );
    expect(firstMoveSecondsLeft(next, 1_000_000)).toBeNull();
  });
  it("not shown when opponent already moved", () => {
    const v = applyBoardEvent(null, full("e2e4", exp), { ...ctx, myLichessId: "bob" });
    expect(firstMoveSecondsLeft(v, 1_000_000)).toBeNull();
  });
  it("no stale countdown for finished/expired/missing expiration", () => {
    expect(
      firstMoveSecondsLeft(applyBoardEvent(null, full("", exp, "aborted"), ctx), 1_000_000),
    ).toBeNull();
    expect(firstMoveSecondsLeft(applyBoardEvent(null, full("", exp), ctx), 1_030_000)).toBeNull();
    expect(firstMoveSecondsLeft(applyBoardEvent(null, full(""), ctx), 1_000_000)).toBeNull();
  });
});
