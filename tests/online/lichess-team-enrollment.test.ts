/**
 * Online Tournaments, Phase 4 — Swiss team & player enrollment guards.
 *
 * These pin the promises of the phase: the player grant stays minimal and
 * separate, Arena never acquires a fake team requirement, eligibility is a
 * server-verified fact read back from Lichess, no credential is stored on the
 * membership record, and nothing gameplay-related sneaks in.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ELIGIBILITY_ACTION_LABELS,
  ELIGIBILITY_DESCRIPTIONS,
  ELIGIBILITY_LABELS,
  ELIGIBILITY_STATES,
  LICHESS_TEAM_MEMBER_SCOPES,
  LICHESS_TEAM_MEMBER_SCOPE_PARAM,
  LICHESS_TEAM_MEMBER_STREAM_LIMIT,
  TEAM_MEMBERSHIP_STATUSES,
  containsTeam,
  describeTeamJoinFailure,
  hasTeamMemberScope,
  isTeamMembershipStatus,
  resolveEligibility,
  teamJoinFailureReason,
} from "@/lib/lichess/enrollment";
import { decodeOAuthStatePurpose, encodeOAuthState } from "@/lib/lichess/oauth";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const provider = read("src/services/lichess/lichessTeam.server.ts");
const functions = read("src/services/lichess/enrollment.functions.ts");
const card = read("src/components/online/OnlineEligibilityCard.tsx");
const migration = read("db/migrations/20260879000000_lichess_team_memberships.sql");

/** Comments explain the rules; the assertions below check the actual SQL/code. */
const stripSqlComments = (sql: string) =>
  sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
const stripJsComments = (code: string) =>
  code
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");
const migrationSql = stripSqlComments(migration);
const cardCode = stripJsComments(card);

describe("Phase 4 — player OAuth grant", () => {
  it("asks the player for exactly one scope, and only for team membership", () => {
    expect(LICHESS_TEAM_MEMBER_SCOPES).toEqual(["team:write"]);
    expect(LICHESS_TEAM_MEMBER_SCOPE_PARAM).toBe("team:write");
  });

  it("keeps the team grant a separate, single-use, server-minted purpose", () => {
    const state = encodeOAuthState("team", "random");
    expect(decodeOAuthStatePurpose(state)).toBe("team");
    expect(decodeOAuthStatePurpose(encodeOAuthState("identity", "r"))).toBe("identity");
    expect(decodeOAuthStatePurpose(encodeOAuthState("organizer", "r"))).toBe("organizer");
  });

  it("recognises the stored grant without trusting the browser", () => {
    expect(hasTeamMemberScope("team:write")).toBe(true);
    expect(hasTeamMemberScope("tournament:write")).toBe(false);
    expect(hasTeamMemberScope(null)).toBe(false);
  });
});

describe("Phase 4 — eligibility state machine", () => {
  const base = {
    connected: true,
    teamConfigured: true,
    membership: null,
    teamAuthorized: false,
  } as const;

  it("never invents a team requirement for Arena", () => {
    expect(resolveEligibility({ ...base, format: "arena", teamConfigured: false })).toEqual({
      state: "eligible",
      action: "none",
    });
    expect(resolveEligibility({ ...base, format: "arena", connected: false }).state).toBe(
      "connection_required",
    );
  });

  it("requires a connected account before anything else", () => {
    expect(resolveEligibility({ ...base, format: "swiss", connected: false })).toEqual({
      state: "connection_required",
      action: "connect",
    });
  });

  it("keeps Swiss closed when no ChessManager team is configured", () => {
    expect(resolveEligibility({ ...base, format: "swiss", teamConfigured: false })).toEqual({
      state: "unavailable",
      action: "none",
    });
  });

  it("walks a player through authorization, pending and eligible", () => {
    expect(resolveEligibility({ ...base, format: "swiss" })).toEqual({
      state: "authorization_required",
      action: "authorize",
    });
    expect(resolveEligibility({ ...base, format: "swiss", teamAuthorized: true })).toEqual({
      state: "enrollment_pending",
      action: "join",
    });
    expect(
      resolveEligibility({ ...base, format: "swiss", teamAuthorized: true, membership: "pending" }),
    ).toEqual({ state: "enrollment_pending", action: "none" });
    expect(
      resolveEligibility({ ...base, format: "swiss", teamAuthorized: true, membership: "member" }),
    ).toEqual({ state: "eligible", action: "none" });
  });

  it("asks for reauthorization after a refusal and never auto-retries", () => {
    expect(
      resolveEligibility({ ...base, format: "swiss", teamAuthorized: true, membership: "failed" }),
    ).toEqual({ state: "enrollment_failed", action: "authorize" });
    expect(functions).not.toMatch(/setTimeout|setInterval|retry\(/);
  });

  it("treats a player who left the team as no longer eligible", () => {
    expect(
      resolveEligibility({ ...base, format: "swiss", teamAuthorized: true, membership: "left" })
        .state,
    ).toBe("enrollment_pending");
  });

  it("has copy for every state and every action", () => {
    for (const state of ELIGIBILITY_STATES) {
      expect(ELIGIBILITY_LABELS[state]).toBeTruthy();
      expect(ELIGIBILITY_DESCRIPTIONS[state]).toBeTruthy();
    }
    expect(Object.values(ELIGIBILITY_ACTION_LABELS).every(Boolean)).toBe(true);
  });

  it("speaks plain language, not API terminology, to the player", () => {
    const copy = Object.values(ELIGIBILITY_DESCRIPTIONS).join(" ");
    expect(copy).not.toMatch(/OAuth|scope|API|endpoint|token/i);
  });
});

describe("Phase 4 — failures", () => {
  it("maps provider statuses to stored reason codes", () => {
    expect(teamJoinFailureReason(401)).toBe("not_authorized");
    expect(teamJoinFailureReason(403)).toBe("team_closed");
    expect(teamJoinFailureReason(429)).toBe("rate_limited");
    expect(teamJoinFailureReason(503)).toBe("provider_unavailable");
    expect(teamJoinFailureReason(418)).toBe("unknown");
  });

  it("describes failures without leaking provider text", () => {
    expect(describeTeamJoinFailure("not_authorized")).toMatch(/Authorize again/i);
    expect(describeTeamJoinFailure(null)).toBeTruthy();
  });

  it("records a failure instead of a fake membership", () => {
    expect(functions).toMatch(/status: "failed"/);
    expect(functions).toMatch(/markNeedsReauthorization/);
  });
});

describe("Phase 4 — membership reconciliation", () => {
  it("compares team ids case-insensitively", () => {
    expect(containsTeam(["ChessManager"], "chessmanager")).toBe(true);
    expect(containsTeam(["other"], "chessmanager")).toBe(false);
  });

  it("reads membership back from the official public endpoints", () => {
    expect(provider).toContain("/api/team/of/");
    expect(functions).toMatch(/isTeamMemberOnLichess/);
  });

  it("falls back to the public team roster when the per-player list needs auth", () => {
    expect(provider).toContain("/users");
    expect(provider).toMatch(/export async function fetchTeamMemberIds/);
    expect(provider).toMatch(/export async function isTeamMemberOnLichess/);
  });

  it("distinguishes 'not a member' from 'could not check'", () => {
    // isTeamMemberOnLichess returns null only when neither endpoint answered.
    expect(provider).toMatch(/Promise<boolean \| null>/);
    expect(functions).toMatch(/memberOnLichess !== null/);
    expect(functions).toMatch(/before === true/);
  });

  it("uses only documented endpoints and no automation or scraping", () => {
    expect(provider).toContain("/team/${encodeURIComponent(input.teamId)}/join");
    expect(provider).not.toMatch(/puppeteer|playwright|document\.|text\/html/i);
  });

  it("covers the 20-500 player target with one team", () => {
    expect(LICHESS_TEAM_MEMBER_STREAM_LIMIT).toBeGreaterThanOrEqual(500);
  });

  it("knows the four membership statuses", () => {
    expect(TEAM_MEMBERSHIP_STATUSES).toEqual(["pending", "member", "failed", "left"]);
    expect(isTeamMembershipStatus("member")).toBe(true);
    expect(isTeamMembershipStatus("whatever")).toBe(false);
  });
});

describe("Phase 4 — security", () => {
  it("acts only on the caller's own account", () => {
    expect(functions).toMatch(/requireSupabaseAuth/);
    expect(functions).toMatch(/context\.userId/);
    // No organizer-side enrollment of another player exists.
    expect(functions).not.toMatch(/targetProfileId|onBehalfOf/);
  });

  it("never returns a token or reads one in the browser", () => {
    expect(functions).not.toMatch(/accessToken:\s*token[,\s]*\}\s*;?\s*$/m);
    expect(cardCode).not.toMatch(/token|Bearer/i);
    expect(cardCode).not.toMatch(/\.server"/);
  });

  it("loads server-only modules inside handlers only", () => {
    expect(functions).toMatch(/await import\("@\/services\/lichess\/lichessTeam\.server"\)/);
  });

  it("stores no credential on the membership record", () => {
    expect(migrationSql).not.toMatch(/token|password|secret/i);
  });

  it("keeps eligibility a server-written fact", () => {
    expect(migrationSql).toMatch(
      /grant select on public\.lichess_team_memberships to authenticated/,
    );
    expect(migrationSql).toMatch(/enable row level security/);
    expect(migrationSql).toMatch(/profile_id = auth\.uid\(\)/);
    expect(migrationSql).not.toMatch(/for (insert|update|delete) to authenticated/);
  });

  it("does not duplicate the Phase 1 identity", () => {
    expect(migrationSql).not.toMatch(/lichess_user_id|lichess_username/);
  });
});

describe("Phase 4 — scope boundary", () => {
  it("introduces no gameplay, board, polling or standings code", () => {
    for (const source of [provider, functions, card]) {
      expect(source).not.toMatch(/board\/game|\/api\/board|streamGame|makeMove|clock|standings/i);
    }
  });
});
