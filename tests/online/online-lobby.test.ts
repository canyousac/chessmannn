/**
 * Online Tournaments, Phase 5 — lobby guards.
 *
 * These pin the promises of the phase: player permissions are format aware,
 * joining is idempotent, a failed verification never overwrites a known state,
 * participation is server-written only, organizer counts are honest, and no
 * gameplay code sneaks in.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  LICHESS_PLAY_SCOPE_PARAM,
  LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM,
  LOBBY_ACTION_LABELS,
  LOBBY_DESCRIPTIONS,
  LOBBY_LABELS,
  LOBBY_STATES,
  PARTICIPANT_STATES,
  READINESS_LOBBY_NOTE,
  absenceIsConclusive,
  acceptsJoins,
  describeJoinFailure,
  hasPlayScope,
  isParticipantState,
  joinFailureReason,
  lichessLobbyPaths,
  playScopeParam,
  resolveLobbyState,
  type LobbyInput,
} from "@/lib/online/participation";
import { decodeOAuthStatePurpose, encodeOAuthState } from "@/lib/lichess/oauth";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const pure = read("src/lib/online/participation.ts");
const provider = read("src/services/online/lichessOnlineProvider.server.ts");
const functions = read("src/services/online/onlineLobby.functions.ts");
const writes = read("src/services/online/participants.server.ts");
const lobbyUi = read("src/components/online/OnlineTournamentLobby.tsx");
const readinessUi = read("src/components/online/OnlineReadinessCard.tsx");
const migration = read("db/migrations/20260880000000_online_tournament_participants.sql");

const stripSqlComments = (sql: string) =>
  sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
const migrationSql = stripSqlComments(migration);

const base: LobbyInput = {
  externalLinked: true,
  format: "arena",
  phase: "created",
  connected: true,
  eligible: true,
  playAuthorized: true,
  participant: "not_joined",
};

/* -------------------------------------------------------------------------- */

describe("Phase 5 — format-aware player permissions", () => {
  it("asks an Arena player for tournament participation only", () => {
    expect(playScopeParam("arena")).toBe("tournament:write");
    expect(playScopeParam("arena", { needsTeamGrant: true })).toBe("tournament:write");
    expect(LICHESS_PLAY_SCOPE_PARAM).toBe("tournament:write");
  });

  it("adds the team grant only for a Swiss player who still needs eligibility", () => {
    expect(playScopeParam("swiss")).toBe("tournament:write");
    expect(playScopeParam("swiss", { needsTeamGrant: false })).toBe("tournament:write");
    expect(playScopeParam("swiss", { needsTeamGrant: true })).toBe(
      LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM,
    );
    expect(LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM).toBe("team:write tournament:write");
  });

  it("derives the requested grant from the stored format, never from the browser", () => {
    expect(functions).toContain("playScopeParam(tournament.format");
    expect(functions).toContain('tournament.format === "swiss" && !eligibility.eligible');
    // The only browser input is the ChessManager tournament id.
    expect(functions).toContain("A tournament is required.");
    expect(functions).not.toMatch(/input\.(externalTournamentId|provider|format|lichessUser)/);
  });

  it("keeps the player grants separate and single-use in the OAuth state", () => {
    expect(decodeOAuthStatePurpose(encodeOAuthState("play", "r"))).toBe("play");
    expect(decodeOAuthStatePurpose(encodeOAuthState("play_team", "r"))).toBe("play_team");
    // Prefix collision guard: the wider grant must not decode as the narrower.
    expect(decodeOAuthStatePurpose(encodeOAuthState("play_team", "r"))).not.toBe("play");
    expect(decodeOAuthStatePurpose(encodeOAuthState("organizer", "r"))).toBe("organizer");
    expect(decodeOAuthStatePurpose(encodeOAuthState("team", "r"))).toBe("team");
    expect(decodeOAuthStatePurpose(encodeOAuthState("identity", "r"))).toBe("identity");
  });

  it("recognises the participation grant in a stored scope string", () => {
    expect(hasPlayScope("tournament:write")).toBe(true);
    expect(hasPlayScope("team:write tournament:write")).toBe(true);
    expect(hasPlayScope("team:write")).toBe(false);
    expect(hasPlayScope(null)).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */

describe("Phase 5 — lobby state machine", () => {
  it("walks the player through connection, eligibility, permission, join", () => {
    expect(resolveLobbyState({ ...base, connected: false })).toEqual({
      state: "lichess_required",
      action: "connect",
    });
    expect(resolveLobbyState({ ...base, eligible: false })).toEqual({
      state: "eligibility_required",
      action: "eligibility",
    });
    expect(resolveLobbyState({ ...base, playAuthorized: false })).toEqual({
      state: "permission_required",
      action: "authorize",
    });
    expect(resolveLobbyState(base)).toEqual({ state: "ready_to_join", action: "join" });
  });

  it("never offers Join again once Lichess confirmed the player is in", () => {
    expect(resolveLobbyState({ ...base, participant: "joined" })).toEqual({
      state: "joined",
      action: "withdraw",
    });
    expect(resolveLobbyState({ ...base, participant: "joined", phase: "finished" })).toEqual({
      state: "joined",
      action: "none",
    });
  });

  it("says the tournament is not ready once the player has done everything they can", () => {
    // Sequencing fix: `not_ready` is now the state AFTER permission is granted,
    // not a wall that hides the permission step.
    expect(resolveLobbyState({ ...base, externalLinked: false })).toEqual({
      state: "not_ready",
      action: "none",
    });
  });

  it("closes the lobby for a finished tournament the player never joined", () => {
    expect(resolveLobbyState({ ...base, phase: "finished" })).toEqual({
      state: "tournament_closed",
      action: "none",
    });
  });

  it("lets a withdrawn or failed player try again while the event is open", () => {
    expect(resolveLobbyState({ ...base, participant: "withdrawn" }).action).toBe("join");
    expect(resolveLobbyState({ ...base, participant: "join_failed" }).action).toBe("join");
    expect(resolveLobbyState({ ...base, participant: "join_pending" }).state).toBe("join_pending");
  });

  it("has copy for every state and action", () => {
    for (const state of LOBBY_STATES) {
      expect(LOBBY_LABELS[state]).toBeTruthy();
      expect(LOBBY_DESCRIPTIONS[state]).toBeTruthy();
    }
    for (const action of ["connect", "eligibility", "authorize", "join", "withdraw"] as const) {
      expect(LOBBY_ACTION_LABELS[action]).toBeTruthy();
    }
  });
});

/* -------------------------------------------------------------------------- */

describe("Phase 5 — official endpoints and provider boundary", () => {
  it("builds exactly the documented Arena and Swiss paths", () => {
    expect(lichessLobbyPaths("arena", "8u3UBR4d")).toEqual({
      status: "/api/tournament/8u3UBR4d",
      join: "/api/tournament/8u3UBR4d/join",
      withdraw: "/api/tournament/8u3UBR4d/withdraw",
      results: "/api/tournament/8u3UBR4d/results",
    });
    expect(lichessLobbyPaths("swiss", "abc")).toEqual({
      status: "/api/swiss/abc",
      join: "/api/swiss/abc/join",
      withdraw: "/api/swiss/abc/withdraw",
      results: "/api/swiss/abc/results",
    });
  });

  it("escapes the external id instead of interpolating it raw", () => {
    expect(lichessLobbyPaths("arena", "a b/c").join).toBe("/api/tournament/a%20b%2Fc/join");
  });

  it("keeps every Lichess call behind the server-only provider", () => {
    expect(lobbyUi).not.toContain("lichess.org");
    expect(readinessUi).not.toContain("lichess.org");
    // No direct network call from the lobby. `refetch(` (re-reading a server
    // function through React Query) is deliberately not a `fetch(` call site.
    expect(lobbyUi).not.toMatch(/\bfetch\(/);
    expect(provider).toContain("getParticipantState");
    expect(provider).toContain("join");
    expect(provider).toContain("withdraw");
    expect(provider).toContain("getStatus");
  });

  it("serializes provider requests and bounds them with a timeout", () => {
    expect(provider).toContain("sequence(");
    expect(provider).toContain("REQUEST_TIMEOUT_MS");
    expect(provider).toContain("AbortController");
  });

  it("never logs or returns the player's token", () => {
    expect(provider).not.toContain("console.");
    expect(functions).not.toContain("console.");
    expect(functions).not.toMatch(/return[^\n]*accessToken/);
    expect(lobbyUi).not.toContain("accessToken");
  });
});

/* -------------------------------------------------------------------------- */

describe("Phase 5 — idempotency and non-destructive reconciliation", () => {
  it("returns early when the record already says joined", () => {
    expect(functions).toContain('if (existing.state === "joined")');
    expect(functions).toContain("LOBBY_MESSAGES.alreadyJoined");
  });

  it("reconciles an already-joined Lichess account instead of joining twice", () => {
    expect(functions).toContain("const before = await provider.getParticipantState(");
    expect(functions).toContain("if (before === true)");
  });

  it("treats an unverifiable absence as 'couldn't check', never as 'not joined'", () => {
    expect(absenceIsConclusive("created")).toBe(false);
    expect(absenceIsConclusive("unknown")).toBe(false);
    expect(absenceIsConclusive("started")).toBe(true);
    expect(absenceIsConclusive("finished")).toBe(true);
    expect(provider).toContain("absenceIsConclusive(phase) ? false : null");
    // A null answer leaves the stored state untouched.
    expect(functions).toContain("if (onLichess !== null)");
  });

  it("only joins while the external tournament accepts players", () => {
    expect(acceptsJoins("created")).toBe(true);
    expect(acceptsJoins("started")).toBe(true);
    expect(acceptsJoins("finished")).toBe(false);
    expect(functions).toContain("!acceptsJoins(status.phase)");
  });

  it("keeps one participation row per player and tournament", () => {
    expect(migrationSql).toContain("unique (tournament_id, profile_id)");
    expect(writes).toContain('onConflict: "tournament_id,profile_id"');
  });

  it("maps provider statuses to plain-language reasons", () => {
    expect(joinFailureReason(401)).toBe("not_authorized");
    expect(joinFailureReason(403)).toBe("not_eligible");
    expect(joinFailureReason(429)).toBe("rate_limited");
    expect(joinFailureReason(503)).toBe("provider_unavailable");
    expect(describeJoinFailure("rate_limited")).toMatch(/try again/i);
    expect(describeJoinFailure(null)).toBeTruthy();
  });
});

/* -------------------------------------------------------------------------- */

describe("Phase 5 — participation is server-owned", () => {
  it("grants the browser read access only", () => {
    expect(migrationSql).toContain(
      "grant select on public.online_tournament_participants to authenticated",
    );
    expect(migrationSql).toContain(
      "grant all on public.online_tournament_participants to service_role",
    );
    expect(migrationSql).toContain(
      "alter table public.online_tournament_participants enable row level security",
    );
    expect(migrationSql).not.toMatch(/for (insert|update|delete)/);
  });

  it("lets a player read their own row and an organizer read their tournament", () => {
    expect(migrationSql).toContain("profile_id = auth.uid()");
    expect(migrationSql).toContain("public.can_read_tournament(tournament_id)");
  });

  it("stores no credential on the participation record", () => {
    expect(migrationSql).not.toMatch(/token|secret|password/i);
  });

  it("writes participation with the service role only", () => {
    expect(writes).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(functions).toContain("saveParticipation");
    expect(isParticipantState("joined")).toBe(true);
    expect(isParticipantState("playing")).toBe(false);
    expect(PARTICIPANT_STATES).toContain("withdrawn");
  });

  it("acts only on the authenticated caller", () => {
    expect(functions).toContain("requireSupabaseAuth");
    expect(functions).toContain("context.userId");
    expect(functions).not.toMatch(/input\.profileId|data\.profileId/);
  });
});

/* -------------------------------------------------------------------------- */

describe("Phase 5 — honest organizer readiness", () => {
  it("separates roster registration from lobby participation", () => {
    expect(functions).toContain("rosterLinked: false");
    expect(READINESS_LOBBY_NOTE).toMatch(/not whole-roster totals/i);
    expect(readinessUi).toContain("registrationGroup");
    expect(readinessUi).toContain("lobbyGroup");
  });

  it("counts lobby figures from real participation rows only", () => {
    expect(functions).toContain('.from("online_tournament_participants")');
    expect(functions).toContain('row.state === "joined"');
  });

  it("shows the limitation whenever the roster is not linked to accounts", () => {
    expect(readinessUi).toContain("view.rosterLinked ? undefined : view.note");
  });
});

/* -------------------------------------------------------------------------- */

describe("Phase 5 — boundary: no gameplay", () => {
  const phase5Sources = [pure, provider, functions, writes, lobbyUi, readinessUi];

  it("contains no board, move, clock or game-stream code", () => {
    for (const source of phase5Sources) {
      expect(source).not.toMatch(/\bchessboard\b|\bmakeMove\b|\bboard\/stream\b|\/api\/board\//i);
      expect(source).not.toMatch(/\bgameStateStream\b|\bstreamGame\b/i);
    }
  });

  it("adds no polling loop or realtime subscription", () => {
    for (const source of phase5Sources) {
      expect(source).not.toMatch(/setInterval|refetchInterval|supabase\.channel/);
    }
  });
});
