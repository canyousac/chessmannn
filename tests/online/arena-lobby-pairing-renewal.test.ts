/**
 * Online Tournaments, Phase 6 pairing fix — renewal runs from the LOBBY.
 *
 * The bug this pins: the renewal machinery was correct but mounted only on the
 * live game screen and gated on `boardAuthorized`. That produced a deadlock —
 * the lobby never renewed `pairMeAsap`, renewal only started once a game
 * existed, and a game could not exist without renewal. Players were forced to
 * open lichess.org to get paired.
 *
 * The fix reuses the existing hook and the existing server function from the
 * lobby, with participation plus the Lichess tournament permission as the only
 * gate. Nothing about the cadence, the request queue, the stop reasons, the
 * Board API or the server relay changes.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  PAIRING_RENEWAL_INTERVAL_MS,
  PAIR_ME_ASAP_EXPIRY_MS,
  PAIR_ME_ASAP_PARAM,
  joinBodyParams,
  renewalFitsExpiry,
  shouldKeepRenewing,
  type PairingTick,
} from "@/lib/online/pairing";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const lobby = read("src/components/online/OnlineTournamentLobby.tsx");
const panel = read("src/components/online/LiveGamePanel.tsx");
const hook = read("src/hooks/useArenaPairingRenewal.ts");
const renewalFns = read("src/services/online/pairing.functions.ts");
const provider = read("src/services/online/lichessOnlineProvider.server.ts");
const participation = read("src/lib/online/participation.ts");

/* -------------------------------------------------------------------------- */
/* A — Before the Arena starts                                                 */
/* -------------------------------------------------------------------------- */

describe("A — joining before the Arena starts", () => {
  it("issues no pairMeAsap request while the Arena has not started", () => {
    // The started check precedes the only join call in the renewal path, so a
    // pre-start tick performs no Lichess join at all.
    const startedGuard = renewalFns.indexOf('status.phase !== "started"');
    const joinCall = renewalFns.indexOf("provider.join(");
    expect(startedGuard).toBeGreaterThan(-1);
    expect(joinCall).toBeGreaterThan(startedGuard);
    expect(renewalFns).toContain("return keepWaiting(false, false)");
    // And a pre-start body would carry nothing even if one were built.
    expect([...joinBodyParams("arena").keys()]).toEqual([]);
  });

  it("keeps the player joined in ChessManager while waiting for the start", () => {
    expect(lobby).toContain('lobbyOnline.state === "joined"');
    // A not-yet-started Arena is still a renewable state: only a finished one
    // is excluded client-side; every other stop decision belongs to the server.
    expect(lobby).toContain('!== "finished"');
  });
});

/* -------------------------------------------------------------------------- */
/* B — The Arena starts: lobby renewal becomes active                          */
/* -------------------------------------------------------------------------- */

describe("B — renewal is driven from the ChessManager lobby", () => {
  it("mounts the existing renewal hook on the lobby, without duplicating its logic", () => {
    expect(lobby).toContain(
      'import { useArenaPairingRenewal } from "@/hooks/useArenaPairingRenewal"',
    );
    expect(lobby).toContain("useArenaPairingRenewal({");
    // No second implementation, no second timer, no direct Lichess call.
    expect(lobby).not.toContain("setInterval");
    expect(lobby).not.toContain("pairMeAsap");
    expect(lobby).not.toContain("lichess.org/api");
    expect(lobby).not.toContain("refetchInterval");
  });

  it("enables renewal exactly for an Arena participant who is waiting", () => {
    expect(lobby).toContain('lobbyOnline.format === "arena"');
    expect(lobby).toContain('lobbyOnline.state === "joined"');
    expect(lobby).toContain("lobbyOnline.playAuthorized");
    expect(lobby).toContain("!currentGameId");
    expect(lobby).toContain("enabled: renewalEnabled");
  });

  it("re-evaluates the cycle when the Arena phase changes", () => {
    expect(lobby).toContain("restartKey:");
    expect(hook).toContain("restartKey");
  });
});

/* -------------------------------------------------------------------------- */
/* C — Renewal itself                                                          */
/* -------------------------------------------------------------------------- */

describe("C — pairMeAsap is renewed inside the documented expiry", () => {
  it("sends pairMeAsap=true on a started Arena", () => {
    expect(joinBodyParams("arena", { pairMeAsap: true }).get(PAIR_ME_ASAP_PARAM)).toBe("true");
    expect(renewalFns).toContain("provider.join(ref, player.accessToken, { pairMeAsap: true })");
  });

  it("renews before the one-minute expiry, at the unchanged 45-second cadence", () => {
    expect(PAIRING_RENEWAL_INTERVAL_MS).toBe(45_000);
    expect(PAIRING_RENEWAL_INTERVAL_MS).toBeLessThan(PAIR_ME_ASAP_EXPIRY_MS);
    expect(renewalFitsExpiry()).toBe(true);
    expect(
      shouldKeepRenewing({
        status: "waiting",
        nextRenewalInMs: PAIRING_RENEWAL_INTERVAL_MS,
        started: true,
        renewed: true,
      }),
    ).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* D — Pairing found from the lobby                                            */
/* -------------------------------------------------------------------------- */

describe("D — a discovered game takes the player to the ChessManager game screen", () => {
  it("stops renewing as soon as the server reports game_found", () => {
    const found: PairingTick = { status: "stopped", reason: "game_found", gameId: "abc123" };
    expect(shouldKeepRenewing(found)).toBe(false);
    expect(hook).toContain('result.reason === "game_found"');
    expect(hook).toContain("onGameFoundRef.current()");
  });

  it("navigates the lobby to the ChessManager game route, with no manual refresh", () => {
    expect(lobby).toContain("onGameFound:");
    expect(lobby).toContain('navigate({ to: "/tournaments/$slug/game"');
    // The Lichess game URL is never the flow: the game screen resolves the
    // game through the existing server-side mechanism.
    expect(lobby).not.toContain("lichess.org/@/");
    expect(lobby).not.toContain("https://lichess.org/" + "${");
  });
});

/* -------------------------------------------------------------------------- */
/* E — Authorization separation                                                */
/* -------------------------------------------------------------------------- */

describe("E — tournament:write is enough; board:play is not required to renew", () => {
  it("no longer gates renewal on boardAuthorized anywhere", () => {
    expect(lobby).not.toContain("boardAuthorized");
    // The panel still mounts renewal, but purely on the waiting state.
    expect(panel).toContain("enabled: Boolean(handle && (!handle.gameId || finished))");
    expect(panel).not.toContain("handle.boardAuthorized && (!handle.gameId");
  });

  it("keeps boardAuthorized as the requirement for actually playing", () => {
    expect(panel).toContain("if (!handle.boardAuthorized)");
    expect(panel).toContain("enabled: Boolean(handle?.gameId && handle.boardAuthorized)");
  });

  it("does not widen the OAuth scopes used for pairing", () => {
    expect(participation).toContain('LICHESS_PLAY_SCOPES = ["tournament:write"]');
    expect(lobby).not.toContain("board:play");
    expect(renewalFns).not.toContain("board:play");
  });
});

/* -------------------------------------------------------------------------- */
/* F & G — Withdrawal, finish and close                                        */
/* -------------------------------------------------------------------------- */

describe("F/G — renewal stops on withdrawal, finish and close", () => {
  it("stops for every terminal condition the server can report", () => {
    for (const reason of [
      "withdrawn",
      "not_joined",
      "tournament_finished",
      "tournament_closed",
      "not_arena",
      "not_authorized",
      "rate_limited",
    ] as const) {
      expect(shouldKeepRenewing({ status: "stopped", reason, gameId: null })).toBe(false);
    }
    expect(renewalFns).toContain('return stop("withdrawn")');
    expect(renewalFns).toContain('return stop("not_joined")');
    expect(renewalFns).toContain('return stop("tournament_finished")');
    expect(renewalFns).toContain('return stop("tournament_closed")');
    expect(renewalFns).toContain('return stop("not_arena")');
    expect(renewalFns).toContain('stop("not_authorized")');
  });

  it("tears the lobby cycle down when the gate closes", () => {
    // The hook owns teardown; the lobby only supplies `enabled`.
    expect(hook).toContain("if (!enabled) return");
    expect(hook).toContain("cancelled = true");
    expect(hook).toContain("clearTimeout(timer)");
  });
});

/* -------------------------------------------------------------------------- */
/* H — Rate limiting                                                           */
/* -------------------------------------------------------------------------- */

describe("H — the existing queue and 429 cooldown are untouched", () => {
  it("routes every renewal through the one serialized provider with its cooldown", () => {
    expect(provider).toContain("queue");
    expect(provider).toContain("429");
    expect(renewalFns).toContain('stop("rate_limited")');
    // No second queue, and no client-side retry storm.
    expect(lobby).not.toContain("queue");
    expect(hook).not.toContain("setInterval");
  });
});
