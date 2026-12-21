// Phase 6.0 Sprint 6 — check-in as the active participant boundary.
//
// Covers both data paths: the pure resolver used by the authenticated
// standings/cross-table server functions, and the public snapshot projection.

import { describe, expect, it } from "vitest";
import {
  collectHistoricalPlayerIds,
  filterActiveParticipants,
  resolveActiveParticipantIds,
} from "@/lib/checkin/participants";
import { computeStandings } from "@/services/standings/standings.functions";
import { buildCrossTable } from "@/services/crosstable/crossTable.functions";
import { buildPublicFacts, factsToStandingsInput } from "@/services/public/public.mappers";
import { buildClubReport } from "@/lib/reports/tournament-reports";
import type { RawPublicTournamentData } from "@/services/public/public.types";
import type { StandingsInput } from "@/services/standings/standings.types";

const NAMES: Record<string, string> = {
  siva: "Siva Pullaiah Mangali",
  kumar: "Mangali siva kumar",
  anjali: "Anjali Kumbar",
  sunil: "Sunil Babu Yerragorla",
  neela: "Neelavati",
  samba: "Samba",
};
const ALL = Object.keys(NAMES);
const CHECKED_IN_R1 = ["siva", "kumar", "anjali", "sunil"];
const CHECKED_IN_R2 = [...CHECKED_IN_R1, "neela"];

/** Round 1 with 4 players, Round 2 with 5 (Neelavati arrives and gets the bye). */
const ROUNDS: StandingsInput["rounds"] = [
  {
    round_number: 1,
    is_scored: true,
    pairings: [
      {
        white_player_id: "siva",
        black_player_id: "kumar",
        is_bye: false,
        result_code: "1-0",
      },
      {
        white_player_id: "anjali",
        black_player_id: "sunil",
        is_bye: false,
        result_code: "0.5-0.5",
      },
    ],
  },
  {
    round_number: 2,
    is_scored: true,
    pairings: [
      { white_player_id: "siva", black_player_id: "anjali", is_bye: false, result_code: "1-0" },
      { white_player_id: "kumar", black_player_id: "sunil", is_bye: false, result_code: "0-1" },
      { white_player_id: "neela", black_player_id: null, is_bye: true, result_code: "bye" },
    ],
  },
];

function enrolledPlayers() {
  return ALL.map((id, i) => ({ id, name: NAMES[id], rating: 1500 - i, is_active: true }));
}

/** Mirrors what the server functions do before calling the unchanged engines. */
function activeInput(checkedIn: string[], rounds = ROUNDS): StandingsInput {
  const active = resolveActiveParticipantIds({
    enrolledPlayerIds: ALL,
    checkedInPlayerIds: checkedIn,
    historicalPlayerIds: collectHistoricalPlayerIds(rounds),
    usesCheckIn: true,
  });
  return {
    players: filterActiveParticipants(enrolledPlayers(), active),
    rounds,
    tiebreakOrder: ["buchholz"],
  };
}

describe("active participant resolution", () => {
  it("Case 1 — 6 confirmed / 4 checked in before any round → 4 active", () => {
    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: ALL,
      checkedInPlayerIds: CHECKED_IN_R1,
      historicalPlayerIds: [],
      usesCheckIn: true,
    });
    expect(active.size).toBe(4);
    expect(active.has("samba")).toBe(false);
  });

  it("Case 2 — 6 confirmed / 5 checked in → 5 active", () => {
    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: ALL,
      checkedInPlayerIds: CHECKED_IN_R2,
      historicalPlayerIds: [],
      usesCheckIn: true,
    });
    expect(active.size).toBe(5);
    expect(active.has("neela")).toBe(true);
    expect(active.has("samba")).toBe(false);
  });

  it("Case 3 — nobody checked in → no active participants and no fabricated standings", () => {
    const input = activeInput([], []);
    expect(input.players).toHaveLength(0);
    expect(computeStandings(input).rows).toHaveLength(0);
  });

  it("falls back to the enrolment pool when the tournament has no registrations", () => {
    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: ALL,
      checkedInPlayerIds: [],
      historicalPlayerIds: [],
      usesCheckIn: false,
    });
    expect(active.size).toBe(ALL.length);
  });

  it("Case 5/7 — a player already in history stays active if attendance is revoked", () => {
    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: ALL,
      checkedInPlayerIds: ["neela"],
      historicalPlayerIds: collectHistoricalPlayerIds(ROUNDS),
      usesCheckIn: true,
    });
    for (const id of CHECKED_IN_R2) expect(active.has(id)).toBe(true);
    expect(active.has("samba")).toBe(false);
  });
});

describe("authenticated standings & cross table", () => {
  it("standings show only the active participant set (5, no Samba)", () => {
    const rows = computeStandings(activeInput(CHECKED_IN_R2)).rows;
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.name)).not.toContain("Samba");
    expect(rows.map((r) => r.name)).toContain("Neelavati");
  });

  it("scores still derive from actual pairings/results", () => {
    const rows = computeStandings(activeInput(CHECKED_IN_R2)).rows;
    const by = (id: string) => rows.find((r) => r.player_id === id)!;
    expect(by("siva").score).toBe(2); // won R1 and R2
    expect(by("neela").score).toBe(1); // R2 bye only
    expect(by("neela").gamesPlayed).toBe(0);
    expect(by("kumar").score).toBe(0);
  });

  it("cross table excludes Samba and keeps Round 1 empty for the late arrival", () => {
    const ct = buildCrossTable(activeInput(CHECKED_IN_R2));
    expect(ct.rows).toHaveLength(5);
    expect(ct.rows.map((r) => r.name)).not.toContain("Samba");
    const neela = ct.rows.find((r) => r.player_id === "neela")!;
    expect(neela.cells[0].symbol).toBe("");
    expect(neela.cells[0].pending).toBe(true);
    expect(neela.cells[1].is_bye).toBe(true);
  });

  it("Case 4/9 — a late check-in does not alter historical rounds", () => {
    const before = buildCrossTable(activeInput(CHECKED_IN_R1, [ROUNDS[0]]));
    const after = buildCrossTable(activeInput(CHECKED_IN_R2));
    const r1 = (t: typeof before, id: string) =>
      t.rows.find((r) => r.player_id === id)!.cells.find((c) => c.round_number === 1)!;
    for (const id of CHECKED_IN_R1) {
      expect(r1(after, id).symbol).toBe(r1(before, id).symbol);
      expect(r1(after, id).opponent_id).toBe(r1(before, id).opponent_id);
    }
    expect(before.rows).toHaveLength(4);
  });
});

function publicRaw(checkedInPlayerIds: string[]): RawPublicTournamentData {
  return {
    tournament: {
      id: "t1",
      name: "Club Open",
      slug: "club-open",
      num_rounds: 3,
      pairing_system: "dutch_swiss",
      status: "running",
      current_round: 2,
      tiebreak_order: ["buchholz"],
      created_at: "2026-08-01T00:00:00.000Z",
      updated_at: "2026-08-02T00:00:00.000Z",
      is_public: true,
    },
    players: ALL.map((id) => ({ id, name: NAMES[id], rating: 1500, federation: null })),
    enrollments: ALL.map((id, i) => ({ player_id: id, seed: i + 1, is_active: true })),
    rounds: ROUNDS.map((r) => ({
      round_number: r.round_number,
      status: "completed",
      published_at: "2026-08-02T10:00:00.000Z",
      completed_at: "2026-08-02T12:00:00.000Z",
      pairings: r.pairings.map((p, i) => ({
        board_number: i + 1,
        white_player_id: p.white_player_id,
        black_player_id: p.black_player_id,
        is_bye: p.is_bye,
        results: p.result_code ? [{ result_code: p.result_code, white_score: 1 }] : [],
      })),
    })),
    checkedInPlayerIds,
    usesCheckIn: true,
  };
}

describe("public tournament snapshot", () => {
  const facts = buildPublicFacts(publicRaw(CHECKED_IN_R2));

  it("public Players excludes a registrant who never checked in", () => {
    expect(facts.players).toHaveLength(5);
    const names = facts.players.map((p) => p.name);
    expect(names).not.toContain("Samba");
    expect(names).toContain("Neelavati");
    expect(buildClubReport(facts as never).rows).toHaveLength(5);
  });

  it("public Standings and Cross Table exclude the unchecked-in registrant", () => {
    const input = factsToStandingsInput(facts);
    expect(computeStandings(input).rows.map((r) => r.name)).not.toContain("Samba");
    const ct = buildCrossTable({ ...input, tiebreakOrder: [] });
    expect(ct.rows).toHaveLength(5);
    expect(ct.rows.map((r) => r.name)).not.toContain("Samba");
  });

  it("public Pairings/Results keep the historical rounds exactly as generated", () => {
    expect(facts.rounds).toHaveLength(2);
    expect(facts.rounds[0].pairings).toHaveLength(2);
    expect(facts.rounds[1].pairings).toHaveLength(3);
    expect(facts.rounds[1].pairings.some((p) => p.is_bye && p.white_player_id === "neela")).toBe(
      true,
    );
    expect(facts.rounds[0].pairings.every((p) => p.result_code !== null)).toBe(true);
  });

  it("exposes no payment or private registration data", () => {
    const serialized = JSON.stringify(facts);
    // `registration_number` is deliberately public tournament identification;
    // every other registration-side field must stay out of the projection.
    for (const leak of [
      "payment",
      "phone",
      "email",
      "registration_id",
      "registration_status",
      "public_token",
      "answers",
      "dob",
      "checked_in",
    ]) {
      expect(serialized.toLowerCase()).not.toContain(leak);
    }
  });

  it("falls back to the enrolment pool when the tournament has no registrations", () => {
    const raw = publicRaw([]);
    raw.usesCheckIn = false;
    expect(buildPublicFacts(raw).players).toHaveLength(6);
  });
});
