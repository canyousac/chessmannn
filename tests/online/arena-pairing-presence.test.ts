/**
 * Online Tournaments, Phase 6 correction — Arena pairing presence.
 *
 * The bug: two players who joined an Arena entirely through ChessManager were
 * listed as participants but were never paired. Pairing only started once both
 * opened lichess.org and pressed Join there — Lichess had no presence signal
 * for an API-only participant.
 *
 * The fix: the documented `pairMeAsap=true` on the Arena join endpoint, plus a
 * server-driven renewal inside the documented one-minute expiry.
 *
 * These tests pin that behaviour and the guarantees around it: Swiss untouched,
 * renewal safely inside the expiry, renewal stops on every terminal condition,
 * no concurrent duplicate renewals, joins still idempotent, 429 still handled by
 * the existing serializer, no permanent browser polling, no token in the
 * browser, and game discovery still transitioning to the existing game page.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  PAIRING_RENEWAL_INTERVAL_MS,
  PAIRING_STOP_REASONS,
  PAIR_ME_ASAP_EXPIRY_MS,
  PAIR_ME_ASAP_PARAM,
  describePairingStop,
  isPairingStopReason,
  joinBodyParams,
  renewalFitsExpiry,
  shouldKeepRenewing,
  type PairingTick,
} from "@/lib/online/pairing";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const pure = read("src/lib/online/pairing.ts");
const provider = read("src/services/online/lichessOnlineProvider.server.ts");
const renewalFns = read("src/services/online/pairing.functions.ts");
const lock = read("src/services/online/pairingRenewal.server.ts");
const hook = read("src/hooks/useArenaPairingRenewal.ts");
const panel = read("src/components/online/LiveGamePanel.tsx");
const lobbyFns = read("src/services/online/onlineLobby.functions.ts");
const participation = read("src/lib/online/participation.ts");
const boardAuthz = read("src/services/online/boardGame.server.ts");

/* -------------------------------------------------------------------------- */
/* 1 — Arena join carries the documented parameter                             */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — Arena join sends pairMeAsap", () => {
  it("puts pairMeAsap=true in the Arena join body", () => {
    const body = joinBodyParams("arena", { pairMeAsap: true });
    expect(body.get(PAIR_ME_ASAP_PARAM)).toBe("true");
    expect([...body.keys()]).toEqual([PAIR_ME_ASAP_PARAM]);
  });

  it("wires that body into the single Lichess provider's join call", () => {
    // One client, one join path: the body is built by the shared pure rule,
    // not hand-assembled at a call site.
    expect(provider).toContain("joinBodyParams(ref.format, { pairMeAsap:");
    expect(provider).toMatch(/lichessLobbyPaths\(ref\.format, ref\.externalId\)\.join/);
    // And no component or hook ever talks to Lichess directly.
    expect(panel).not.toContain("lichess.org/api");
    expect(hook).not.toContain("lichess.org");
  });

  /* 2 — Swiss deliberately untouched */
  it("sends no Arena-only parameters on a Swiss join, and never asks for team:write for Arena", () => {
    expect([...joinBodyParams("swiss", { pairMeAsap: true }).keys()]).toEqual([]);
    // Arena play scopes stay tournament-only.
    expect(participation).toContain('LICHESS_PLAY_SCOPES = ["tournament:write"]');
    expect(pure).not.toContain("team:write");
  });
});

/* -------------------------------------------------------------------------- */
/* 3 — Renewal cadence                                                         */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — renewal stays inside the one-minute expiry", () => {
  it("renews with a real margin before the documented expiry, and never exactly on it", () => {
    expect(PAIR_ME_ASAP_EXPIRY_MS).toBe(60_000);
    expect(PAIRING_RENEWAL_INTERVAL_MS).toBe(45_000);
    const margin = PAIR_ME_ASAP_EXPIRY_MS - PAIRING_RENEWAL_INTERVAL_MS;
    expect(margin).toBeGreaterThanOrEqual(10_000);
    expect(margin).toBeLessThanOrEqual(15_000);
    expect(renewalFitsExpiry()).toBe(true);

    // A drift back to a 60s cadence (or past the expiry) fails the guard.
    expect(renewalFitsExpiry(60_000)).toBe(false);
    expect(renewalFitsExpiry(59_000)).toBe(false);
    expect(renewalFitsExpiry(5_000)).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* 4 — Renewal stops on every terminal condition                               */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — renewal stops when it should", () => {
  const stopped = (reason: (typeof PAIRING_STOP_REASONS)[number]): PairingTick => ({
    status: "stopped",
    reason,
    gameId: null,
  });

  it("never schedules another tick after any stop reason", () => {
    for (const reason of PAIRING_STOP_REASONS) {
      expect(isPairingStopReason(reason)).toBe(true);
      expect(shouldKeepRenewing(stopped(reason))).toBe(false);
      expect(describePairingStop(reason)).toBeTruthy();
    }
    expect(
      shouldKeepRenewing({
        status: "waiting",
        nextRenewalInMs: PAIRING_RENEWAL_INTERVAL_MS,
        started: true,
        renewed: true,
      }),
    ).toBe(true);
  });

  it("stops on a discovered game, a withdrawal, and a tournament that no longer pairs", () => {
    // The server decides each of these; the client only obeys.
    expect(renewalFns).toContain('return stop("withdrawn")');
    expect(renewalFns).toContain('return stop("not_joined")');
    expect(renewalFns).toContain('return stop("tournament_finished")');
    expect(renewalFns).toContain('return stop("tournament_closed")');
    expect(renewalFns).toContain('return stop("not_arena")');
    expect(renewalFns).toContain('reason: "game_found"');
    // Withdrawal is checked before any Lichess request is made.
    expect(renewalFns.indexOf('stop("withdrawn")')).toBeLessThan(
      renewalFns.indexOf("provider.join("),
    );
    // The client stops the moment the server says stopped.
    expect(hook).toContain('result.status === "stopped"');
  });

  it("does not renew before the Arena has started", () => {
    // `pairMeAsap` only means anything once pairing is running.
    expect(renewalFns).toContain('status.phase !== "started"');
    expect(renewalFns.indexOf('status.phase !== "started"')).toBeLessThan(
      renewalFns.indexOf("provider.join("),
    );
  });
});

/* -------------------------------------------------------------------------- */
/* 5 — No concurrent duplicate renewal requests                                */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — one renewal at a time", () => {
  it("holds a per-player lock and reports in_flight instead of issuing a second request", async () => {
    const { withRenewalLock, renewalInFlight, resetRenewalLocks } =
      await import("@/services/online/pairingRenewal.server");
    resetRenewalLocks();

    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;

    const first = withRenewalLock("player-1", "t-1", async () => {
      calls += 1;
      await gate;
      return "done";
    });

    // While the first is in flight, a second tick performs no work at all.
    expect(renewalInFlight("player-1", "t-1")).toBe(true);
    const second = await withRenewalLock("player-1", "t-1", async () => {
      calls += 1;
      return "done";
    });
    expect(second).toBeNull();
    expect(calls).toBe(1);

    // A different player is unaffected.
    expect(renewalInFlight("player-2", "t-1")).toBe(false);

    release!();
    expect(await first).toBe("done");
    expect(renewalInFlight("player-1", "t-1")).toBe(false);
    resetRenewalLocks();
  });

  it("releases the lock even when the renewal throws", async () => {
    const { withRenewalLock, renewalInFlight, resetRenewalLocks } =
      await import("@/services/online/pairingRenewal.server");
    resetRenewalLocks();
    await expect(
      withRenewalLock("player-3", "t-1", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(renewalInFlight("player-3", "t-1")).toBe(false);
  });

  it("guards the renewal server function with that lock", () => {
    expect(renewalFns).toContain("withRenewalLock");
    expect(renewalFns).toContain('status: "in_flight"');
    expect(lock).toContain("inFlight.delete(key)");
    // The client keeps a single timer, never a second overlapping one.
    expect(hook).toContain("clearTimeout(timer)");
    expect(hook).not.toContain("setInterval");
  });
});

/* -------------------------------------------------------------------------- */
/* 6 — Joining stays idempotent                                                */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — joins remain idempotent", () => {
  it("keeps the existing not_joined → join_pending → joined flow and creates no duplicate rows", () => {
    expect(participation).toContain("join_pending");
    expect(lobbyFns).toContain("Idempotent by construction");
    // An already-joined player short-circuits rather than re-registering.
    expect(lobbyFns).toMatch(/existing\.state === "joined"/);
    // Renewal itself never inserts a participant row.
    expect(renewalFns).not.toContain(".insert(");
    expect(renewalFns).not.toContain(".upsert(");
  });
});

/* -------------------------------------------------------------------------- */
/* 7 — Rate limiting                                                           */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — 429 handling", () => {
  it("waits a full minute after a 429, through the existing serialized request path", async () => {
    const { rateLimitCooldownRemainingMs } =
      await import("@/services/online/lichessOnlineProvider.server");
    expect(typeof rateLimitCooldownRemainingMs).toBe("function");
    // One request at a time, one cooldown, in the one provider.
    expect(provider).toContain("429");
    expect(provider).toMatch(/60_000|LICHESS_RATE_LIMIT_COOLDOWN_MS/);
    expect(provider).toContain("queue");
    // A rate limit ends renewal rather than hammering Lichess.
    expect(renewalFns).toContain('stop("rate_limited")');
  });
});

/* -------------------------------------------------------------------------- */
/* 8 — No permanent browser polling                                            */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — the browser never polls permanently", () => {
  it("runs the renewal only while the player is actively waiting, on the server's cadence", () => {
    // Gated on the waiting state — before the first game AND after one ends,
    // which is what puts the player back in line without visiting Lichess.
    expect(panel).toContain("!handle.gameId || finished");
    expect(panel).toContain("restartKey");
    expect(hook).toContain("if (!enabled) return");
    expect(hook).toContain("cancelled = true");
    // Cadence comes from the server response, not a hard-coded client timer.
    expect(hook).toContain("result.nextRenewalInMs");
    expect(hook).not.toContain("refetchInterval");
  });
});

/* -------------------------------------------------------------------------- */
/* 9 — Security                                                                */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — no Lichess token or account choice reaches the browser", () => {
  it("resolves account, tournament and token server-side from the authenticated identity", () => {
    expect(renewalFns).toContain("requireSupabaseAuth");
    expect(renewalFns).toContain("context.userId");
    // The browser supplies a ChessManager tournament id and nothing else.
    expect(renewalFns).toContain("tournamentId: input.tournamentId");
    expect(renewalFns).not.toMatch(/input\.(username|lichessUser|gameId|accessToken|externalId)/);
    // The token exists only inside the handler, and only server-side files.
    expect(renewalFns).toContain("player.accessToken");
    expect(hook).not.toContain("accessToken");
    expect(hook).not.toContain("token");
    expect(boardAuthz).toContain("authorizePlayer");
  });
});

/* -------------------------------------------------------------------------- */
/* 10 — Game discovery still owns the transition                               */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — discovery still opens the existing game page", () => {
  it("uses the existing server-side discovery and the existing game screen", () => {
    expect(renewalFns).toContain("findTournamentGame");
    // The renewal does not navigate or invent a game id; it refreshes the
    // existing live-game query, which already resolves the game server-side.
    expect(panel).toContain("onGameFound: () => void query.refetch()");
    expect(hook).not.toContain("navigate(");
    expect(renewalFns).not.toContain("useNavigate");
  });
});

/* -------------------------------------------------------------------------- */
/* 11 — Regression: the original bug                                           */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — regression: API-only joins must be pairable", () => {
  it("never sends an empty Arena join body again", () => {
    // The original join posted `new URLSearchParams()` for every format, which
    // is exactly what left API-only participants unpaired.
    expect(provider).not.toMatch(/join[\s\S]{0,200}body: new URLSearchParams\(\)/);
    expect(joinBodyParams("arena", { pairMeAsap: true }).toString()).toBe("pairMeAsap=true");
  });

  it("documents the official source of the behaviour next to the rule", () => {
    expect(pure).toContain("api-tournament-id-join");
    expect(pure).toContain("expires after one minute");
  });
});
