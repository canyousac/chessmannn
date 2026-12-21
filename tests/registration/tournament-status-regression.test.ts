// Phase 2 regression — tournament status must never be compared to the
// non-existent enum value "completed".
//
// The database enum is ('draft','registration','running','finished','archived').
// A previous revision of public_submit_registration compared against
// 'completed', so every submission tied to a tournament failed with
//   invalid input value for enum tournament_status: "completed"

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { isRegistrationBlockedByTournamentStatus } from "@/lib/registration/tournament-availability";
import {
  CANONICAL_COMPLETED_TOURNAMENT_STATUS,
  isTournamentCompleted,
} from "@/services/tournament/status";

const TOURNAMENT_STATUS_ENUM = [
  "draft",
  "registration",
  "running",
  "finished",
  "archived",
] as const;

describe("registration submission gating by tournament status", () => {
  it("rejects submissions for a finished tournament", () => {
    expect(isRegistrationBlockedByTournamentStatus("finished")).toBe(true);
    expect(isRegistrationBlockedByTournamentStatus("archived")).toBe(true);
  });

  it("accepts submissions for a running tournament", () => {
    expect(isRegistrationBlockedByTournamentStatus("running")).toBe(false);
    expect(isRegistrationBlockedByTournamentStatus("registration")).toBe(false);
    expect(isRegistrationBlockedByTournamentStatus("draft")).toBe(false);
    expect(isRegistrationBlockedByTournamentStatus(null)).toBe(false);
    expect(isRegistrationBlockedByTournamentStatus(undefined)).toBe(false);
  });

  it("uses the canonical helper semantics for every enum value", () => {
    for (const status of TOURNAMENT_STATUS_ENUM) {
      expect(isRegistrationBlockedByTournamentStatus(status)).toBe(isTournamentCompleted(status));
    }
  });

  it("keeps the canonical completed status inside the database enum", () => {
    expect(TOURNAMENT_STATUS_ENUM).toContain(CANONICAL_COMPLETED_TOURNAMENT_STATUS);
    expect(TOURNAMENT_STATUS_ENUM as readonly string[]).not.toContain("completed");
  });
});

describe("public registration SQL write path", () => {
  const migrations = path.resolve(process.cwd(), "db/migrations");
  const fixed = readFileSync(
    path.join(migrations, "20260803000600_registration_tournament_status_fix.sql"),
    "utf8",
  );

  it("guards on finished/archived, never on the invalid 'completed' value", () => {
    expect(fixed).toContain("t.status in ('finished', 'archived')");
    const guardLines = fixed
      .split("\n")
      .filter((line) => line.includes("t.status in ("))
      .join("\n");
    expect(guardLines).not.toContain("completed");
  });

  it("still raises REGISTRATION_UNAVAILABLE for a closed tournament", () => {
    expect(fixed).toContain("REGISTRATION_UNAVAILABLE");
  });
});
