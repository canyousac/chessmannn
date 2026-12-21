/**
 * Online Tournaments, Phase 6 correction — Arena pre-start participation.
 *
 * THE BUG (observed live). ChessManager showed "Joined" and "Waiting for
 * tournament to start" while Lichess reported the Arena as JOIN / 0 players.
 *
 * PROVEN ROOT CAUSE. Participation is stored once per (tournament, player) and
 * records the external tournament it was established against. Re-provisioning
 * detaches the old Lichess Arena and links a new one, but the participation row
 * survives with the OLD external id — and every reader compared only the state,
 * never the id. The live database held `state = 'joined'` against a detached
 * Arena while the currently linked Arena had never been joined. Lichess was
 * right; ChessManager was reading history.
 *
 * Reconciliation could not repair it: before an Arena starts, Lichess' results
 * stream is legitimately empty, so the per-player read is inconclusive and the
 * stale row was preserved.
 *
 * THE FIX. Participation is scoped to the currently linked external tournament
 * everywhere it is read (lobby, game authorization, pairing renewal, organizer
 * readiness), and a join that cannot be confirmed per-player is corroborated
 * against the documented `nbPlayers` field before it is called verified.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  WAITING_DESCRIPTIONS,
  WAITING_LABELS,
  absenceIsConclusive,
  effectiveParticipantState,
  joinRegistered,
  participationMatchesExternal,
  waitingStage,
} from "@/lib/online/participation";
import { joinBodyParams } from "@/lib/online/pairing";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const lobbyFns = read("src/services/online/onlineLobby.functions.ts");
const boardAuthz = read("src/services/online/boardGame.server.ts");
const renewalFns = read("src/services/online/pairing.functions.ts");
const lobbyUi = read("src/components/online/OnlineTournamentLobby.tsx");
const provider = read("src/services/online/lichessOnlineProvider.server.ts");
const diagnostics = read("src/services/online/joinDiagnostics.server.ts");

/* -------------------------------------------------------------------------- */
/* 1 — Participation is scoped to the linked external tournament               */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — participation belongs to one external tournament", () => {
  it("matches only the currently linked external tournament", () => {
    expect(participationMatchesExternal("sHUqenH4", "sHUqenH4")).toBe(true);
    expect(participationMatchesExternal("R1G5G4Rd", "sHUqenH4")).toBe(false);
    expect(participationMatchesExternal(null, "sHUqenH4")).toBe(false);
    expect(participationMatchesExternal("sHUqenH4", null)).toBe(false);
  });

  it("reads a record from a detached Arena as not joined", () => {
    // Exactly the live discrepancy: joined against R1G5G4Rd, linked sHUqenH4.
    expect(effectiveParticipantState("joined", "R1G5G4Rd", "sHUqenH4")).toBe("not_joined");
    expect(effectiveParticipantState("joined", "sHUqenH4", "sHUqenH4")).toBe("joined");
    expect(effectiveParticipantState("withdrawn", "sHUqenH4", "sHUqenH4")).toBe("withdrawn");
    // Withdrawal in a previous Arena does not bar the new one.
    expect(effectiveParticipantState("withdrawn", "R1G5G4Rd", "sHUqenH4")).toBe("not_joined");
  });

  it("scopes the lobby read, the game gate and the renewal read", () => {
    expect(lobbyFns).toContain("effectiveParticipantState(");
    expect(lobbyFns).toContain("external_tournament_id");
    // The scoping moved from the query into the comparison (latency audit:
    // the reads are now issued together), but it is just as strict.
    expect(boardAuthz).toContain(
      "facts.participantExternalTournamentId !== facts.externalTournamentId",
    );
    expect(renewalFns).toContain("participationMatchesExternal(");
  });

  it("does not let a stale row inflate organizer readiness", () => {
    expect(lobbyFns).toContain('select("profile_id, state, external_tournament_id")');
  });
});

/* -------------------------------------------------------------------------- */
/* 2 — Pre-start join: confirmation without a per-player endpoint             */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — pre-start join confirmation", () => {
  it("keeps absence inconclusive before the Arena starts", () => {
    expect(absenceIsConclusive("created")).toBe(false);
    expect(absenceIsConclusive("started")).toBe(true);
    expect(absenceIsConclusive("finished")).toBe(true);
  });

  it("corroborates a pre-start join with the documented player count", () => {
    expect(joinRegistered(1)).toBe(true);
    expect(joinRegistered(2)).toBe(true);
    // A tournament still reporting zero players right after our own join
    // proves the join did not register.
    expect(joinRegistered(0)).toBe(false);
    // No count available is never a negative answer.
    expect(joinRegistered(null)).toBeNull();
    expect(joinRegistered(undefined)).toBeNull();
  });

  it("re-reads the tournament only when the per-player read was inconclusive", () => {
    expect(lobbyFns).toContain("if (after === null) {");
    expect(lobbyFns).toContain("joinRegistered(reread?.players ?? null)");
  });

  it("records not_joined only when Lichess contradicts the join", () => {
    expect(lobbyFns).toContain("after === false || registered === false");
  });

  it("logs development diagnostics from a server-only module, without credentials", () => {
    expect(lobbyFns).toContain("reportJoinCorroboration(");
    // The lobby server functions themselves log nothing at all.
    expect(lobbyFns).not.toContain("console.");
    expect(diagnostics).toContain('process.env["NODE_ENV"] === "production"');
    expect(diagnostics).toContain("externalTournamentId");
    expect(diagnostics).toContain("players");
    expect(diagnostics).not.toContain("token");
    expect(diagnostics).not.toContain("authorization");
  });

  it("still uses only the documented Arena endpoints", () => {
    expect(provider).toContain("joinBodyParams(ref.format, { pairMeAsap:");
    expect(provider).not.toContain("puppeteer");
    expect(provider).not.toContain("text/html");
  });
});

/* -------------------------------------------------------------------------- */
/* 3 — Start transition keeps the documented pairing mechanism                */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — start transition", () => {
  it("sends pairMeAsap for Arena and never for Swiss", () => {
    expect(joinBodyParams("arena", { pairMeAsap: true }).get("pairMeAsap")).toBe("true");
    // Pre-start registration is a plain join: no Arena pairing parameter.
    expect([...joinBodyParams("arena").keys()]).toEqual([]);
    expect([...joinBodyParams("swiss", { pairMeAsap: true }).keys()]).toEqual([]);
  });

  it("renews the pairing intent only once the Arena has started", () => {
    expect(renewalFns).toContain('status.phase !== "started"');
    expect(renewalFns).toContain("provider.join(ref, player.accessToken, { pairMeAsap: true })");
  });

  it("stops renewing when a game is discovered", () => {
    expect(renewalFns).toContain('reason: "game_found"');
  });

  it("never lets the browser supply a game id or a username", () => {
    expect(renewalFns).toContain("tournamentInput");
    expect(renewalFns).not.toContain("gameId: data.");
    expect(renewalFns).not.toContain("data.username");
  });
});

/* -------------------------------------------------------------------------- */
/* 4 — Honest waiting semantics                                               */
/* -------------------------------------------------------------------------- */

describe("Phase 6 — waiting states say what is actually true", () => {
  it("separates not-started, waiting-for-opponent and game-found", () => {
    expect(waitingStage("created", false)).toBe("not_started");
    expect(waitingStage("started", false)).toBe("waiting_opponent");
    expect(waitingStage("created", true)).toBe("game_found");
    expect(waitingStage("started", true)).toBe("game_found");
  });

  it("words each state for a player", () => {
    expect(WAITING_LABELS.not_started).toContain("not started");
    expect(WAITING_DESCRIPTIONS.not_started).toContain("registered");
    expect(WAITING_LABELS.waiting_opponent).toContain("waiting for opponent");
    expect(WAITING_DESCRIPTIONS.game_found).toContain("ready");
  });

  it("shows no game link before a server-discovered game exists", () => {
    expect(lobbyUi).toContain("shouldAutoEnterGame(currentGameId");
    expect(lobbyUi).toContain("waitingStage(");
    // The old wording claimed a state the app had not verified.
    expect(lobbyUi).not.toContain('Waiting for tournament to start"');
  });
});
