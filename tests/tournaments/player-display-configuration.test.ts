/**
 * Tournament Player Display Configuration
 * (migrations 20260832000000 + 20260833000000).
 *
 * Invariants under test:
 *   - the authority is the tournament configuration, never player values,
 *   - configuration is per tournament (no cross-tournament bleed),
 *   - player name is always shown; email/phone are never display columns,
 *   - organizer-only attributes (gender, dob, external id) never reach public
 *     surfaces or exports,
 *   - calculation columns (score, W/D/L, tiebreaks, rank) are never hidden.
 */
import { describe, expect, it } from "vitest";

import {
  DEFAULT_TOURNAMENT_PLAYER_FIELDS,
  FORBIDDEN_PLAYER_DISPLAY_FIELDS,
  MISSING_VALUE,
  PUBLIC_TOURNAMENT_PLAYER_FIELDS,
  TOURNAMENT_PLAYER_FIELDS,
  formatPlayerFieldValue,
  getPublicPlayerFieldVisibility,
  getTournamentPlayerFieldVisibility,
  normalizePlayerFields,
  publicPlayerFields,
  resolveTournamentPlayerFields,
  type TournamentPlayerField,
} from "@/lib/tournaments/player-fields";
import {
  buildCrossTableReport,
  buildClubReport,
  buildStandingsReport,
  registrationNumbersOf,
} from "@/lib/reports/tournament-reports";
import { buildExport } from "@/lib/export/tournament-export";
import { buildPublicFacts } from "@/services/public/public.mappers";
import type { PublicStandings, PublicTournamentSnapshot } from "@/services/public/public.types";
import type { CrossTable } from "@/services/crosstable/crossTable.functions";

function snapshotWith(playerFields: string[]): PublicTournamentSnapshot {
  return {
    tournament: {
      id: "t1",
      name: "Configurable Open",
      slug: "configurable-open",
      num_rounds: 5,
      pairing_system: "dutch_swiss",
      status: "running",
      current_round: 1,
      tiebreak_order: ["buchholz"],
      player_fields: playerFields,
      created_at: "",
      updated_at: "",
    },
    players: [
      {
        id: "p1",
        name: "Anjali Kumar",
        rating: 0,
        federation: null,
        club_name: "Vishal Chess Academy",
        seed: 1,
        is_active: true,
        registration_number: "UCACT-0004",
      },
    ],
    rounds: [],
    fetched_at: "",
    standings: { rows: [], tiebreakOrder: [], roundsCounted: 0 },
    crossTable: { players: [], rows: [] } as unknown as PublicTournamentSnapshot["crossTable"],
  };
}

const standings: PublicStandings = {
  roundsCounted: 1,
  tiebreakOrder: ["buchholz"],
  rows: [
    {
      rank: 1,
      player_id: "p1",
      name: "Anjali Kumar",
      rating: 0,
      score: 1,
      wins: 1,
      draws: 0,
      losses: 0,
      gamesPlayed: 1,
      byes: 0,
      tiebreaks: { buchholz: 1 },
    } as unknown as PublicStandings["rows"][number],
  ],
};

const crossTable = {
  rounds: [1],
  players: [],
  rows: [
    {
      player_id: "p1",
      name: "Anjali Kumar",
      rating: 0,
      score: 1,
      cells: [
        {
          round_number: 1,
          opponent_name: null,
          color: null,
          symbol: "+",
          score: 1,
          is_bye: true,
          pending: false,
        },
      ],
    },
  ],
} as unknown as CrossTable;

function textOf(table: { rows: unknown[][] }): string {
  return table.rows
    .map((r) => r.map((c) => String((c as { text?: string })?.text ?? c)).join("|"))
    .join("\n");
}

describe("configuration vocabulary", () => {
  it("exposes exactly the intended configurable attributes", () => {
    expect([...TOURNAMENT_PLAYER_FIELDS]).toEqual([
      "registration_number",
      "rating",
      "federation",
      "club",
      "gender",
      "dob",
      "external_id",
      "check_in_status",
      "checked_in_time",
      "check_in_method",
    ]);
  });

  it("never allows email or phone as display columns", () => {
    for (const forbidden of FORBIDDEN_PLAYER_DISPLAY_FIELDS) {
      expect(TOURNAMENT_PLAYER_FIELDS as readonly string[]).not.toContain(forbidden);
      expect(normalizePlayerFields([forbidden])).toEqual([]);
    }
  });

  it("keeps the player name unconditionally visible", () => {
    expect(getTournamentPlayerFieldVisibility([]).name).toBe(true);
    expect(getTournamentPlayerFieldVisibility(TOURNAMENT_PLAYER_FIELDS).name).toBe(true);
  });

  it("defaults to registration number, rating and federation", () => {
    expect([...DEFAULT_TOURNAMENT_PLAYER_FIELDS]).toEqual([
      "registration_number",
      "rating",
      "federation",
    ]);
  });
});

describe("every toggle drives exactly its own column", () => {
  const cases: [
    TournamentPlayerField,
    keyof ReturnType<typeof getTournamentPlayerFieldVisibility>,
  ][] = [
    ["registration_number", "registrationNumber"],
    ["rating", "rating"],
    ["federation", "federation"],
    ["club", "club"],
    ["gender", "gender"],
    ["dob", "dob"],
    ["external_id", "externalId"],
  ];

  it.each(cases)("%s toggles on", (field, key) => {
    expect(getTournamentPlayerFieldVisibility([field])[key]).toBe(true);
  });

  it.each(cases)("%s toggles off independently", (field, key) => {
    const others = TOURNAMENT_PLAYER_FIELDS.filter((f) => f !== field);
    const visible = getTournamentPlayerFieldVisibility(others);
    expect(visible[key]).toBe(false);
    for (const [otherField, otherKey] of cases) {
      if (otherField !== field) expect(visible[otherKey]).toBe(true);
    }
  });

  it("hides every configurable column when nothing is enabled", () => {
    const visible = getTournamentPlayerFieldVisibility([]);
    expect(
      Object.entries(visible)
        .filter(([k]) => k !== "name")
        .every(([, v]) => v === false),
    ).toBe(true);
  });
});

describe("fallback behaviour", () => {
  it("uses the explicit configuration when present", () => {
    expect(resolveTournamentPlayerFields({ explicit: ["rating"] })).toEqual(["rating"]);
    expect(resolveTournamentPlayerFields({ explicit: [] })).toEqual([]);
  });

  it("derives from registration form field types, keeping registration numbers", () => {
    expect(
      resolveTournamentPlayerFields({ explicit: null, formFieldTypes: ["text", "club", "rating"] }),
    ).toEqual(["registration_number", "rating", "club"]);
    expect(
      resolveTournamentPlayerFields({ explicit: null, formFieldTypes: ["text", "phone"] }),
    ).toEqual(["registration_number"]);
  });

  it("falls back to the historical default with no registration configuration", () => {
    expect(resolveTournamentPlayerFields({ explicit: null, formFieldTypes: null })).toEqual([
      ...DEFAULT_TOURNAMENT_PLAYER_FIELDS,
    ]);
    expect(getTournamentPlayerFieldVisibility(null).rating).toBe(true);
    expect(getTournamentPlayerFieldVisibility(undefined).club).toBe(false);
  });

  it("ignores unknown or sensitive values in a stored configuration", () => {
    expect(resolveTournamentPlayerFields({ explicit: ["tshirt_size", "email", "rating"] })).toEqual(
      ["rating"],
    );
  });

  it("never infers visibility from player values (0 rating is a real value)", () => {
    const players = [{ rating: 0 }, { rating: 1500 }];
    expect(players.some((p) => p.rating != null)).toBe(true);
    expect(getTournamentPlayerFieldVisibility([]).rating).toBe(false);
  });
});

describe("isolation per tournament", () => {
  it("resolves each tournament independently", () => {
    const a = getTournamentPlayerFieldVisibility(["rating"]);
    const b = getTournamentPlayerFieldVisibility(["club", "gender"]);
    expect([a.rating, a.club, a.gender]).toEqual([true, false, false]);
    expect([b.rating, b.club, b.gender]).toEqual([false, true, true]);
  });

  it("does not mutate the caller's configuration array", () => {
    const config: TournamentPlayerField[] = ["rating"];
    normalizePlayerFields(config);
    publicPlayerFields(config);
    getTournamentPlayerFieldVisibility(config);
    expect(config).toEqual(["rating"]);
  });
});

describe("public surfaces never leak organizer-only attributes", () => {
  it("keeps gender, dob and external id out of the public field list", () => {
    expect(publicPlayerFields([...TOURNAMENT_PLAYER_FIELDS])).toEqual([
      ...PUBLIC_TOURNAMENT_PLAYER_FIELDS,
    ]);
    const visible = getPublicPlayerFieldVisibility([...TOURNAMENT_PLAYER_FIELDS]);
    expect([visible.gender, visible.dob, visible.externalId]).toEqual([false, false, false]);
    expect([visible.rating, visible.club]).toEqual([true, true]);
  });

  it("strips organizer-only fields and PII from the public snapshot", () => {
    const snapshot = buildPublicFacts({
      tournament: {
        id: "t1",
        name: "Configurable Open",
        slug: "configurable-open",
        num_rounds: 5,
        pairing_system: "dutch_swiss",
        status: "running",
        current_round: 1,
        tiebreak_order: [],
        created_at: "",
        updated_at: "",
      } as never,
      players: [
        {
          id: "p1",
          name: "Anjali Kumar",
          rating: 0,
          federation: null,
          club_name: "Vishal Chess Academy",
        },
      ],
      enrollments: [{ player_id: "p1", seed: 1, is_active: true }] as never,
      rounds: [],
      pairings: [],
      playerFields: [...TOURNAMENT_PLAYER_FIELDS],
      registrationNumbers: [{ player_id: "p1", registration_number: "UCACT-0004" }],
    } as never);

    expect(snapshot.tournament.player_fields).toEqual([...PUBLIC_TOURNAMENT_PLAYER_FIELDS]);
    expect(JSON.stringify(snapshot)).not.toMatch(/gender|dob|external_id|email|phone/i);
  });

  it("hides registration numbers everywhere when the toggle is off", () => {
    const snapshot = snapshotWith(["rating"]);
    const off = buildPublicFacts({
      tournament: { ...snapshot.tournament } as never,
      players: [{ id: "p1", name: "Anjali Kumar", rating: 0, federation: null, club_name: null }],
      enrollments: [{ player_id: "p1", seed: 1, is_active: true }] as never,
      rounds: [],
      pairings: [],
      playerFields: ["rating"],
      registrationNumbers: [{ player_id: "p1", registration_number: "UCACT-0004" }],
    } as never);
    expect(registrationNumbersOf(off).size).toBe(0);
    expect(JSON.stringify(off)).not.toContain("UCACT-0004");
  });
});

describe("public reports honour the configuration", () => {
  it("omits Rating when the tournament does not use rating", () => {
    expect(buildClubReport(snapshotWith(["federation"])).columns.map((c) => c.key)).toEqual([
      "seed",
      "name",
      "federation",
    ]);
  });

  it("never renders a generic Status column", () => {
    const report = buildClubReport(snapshotWith([...TOURNAMENT_PLAYER_FIELDS]));
    expect(report.columns.map((c) => c.key)).not.toContain("status");
    expect(textOf(report)).not.toContain("Active");
  });

  it("includes Club when configured", () => {
    const report = buildClubReport(snapshotWith(["rating", "club"]));
    expect(report.columns.map((c) => c.key)).toEqual(["seed", "name", "rating", "club"]);
    expect(textOf(report)).toContain("Vishal Chess Academy");
  });

  it("never renders organizer-only attributes in a public report", () => {
    const report = buildClubReport(snapshotWith([...TOURNAMENT_PLAYER_FIELDS]));
    expect(report.columns.map((c) => c.key)).not.toContain("gender");
    expect(report.columns.map((c) => c.key)).not.toContain("dob");
    expect(report.columns.map((c) => c.key)).not.toContain("external_id");
  });

  it("shows an em dash for an enabled-but-missing federation", () => {
    expect(
      buildClubReport(snapshotWith(["federation"]))
        .rows[0]?.map(String)
        .join("|"),
    ).toContain(MISSING_VALUE);
  });

  it("keeps public standings columns independent of player display configuration", () => {
    for (const fields of [[], ["rating"], [...TOURNAMENT_PLAYER_FIELDS]]) {
      const keys = buildStandingsReport(snapshotWith(fields), standings).columns.map((c) => c.key);
      expect(keys.slice(0, 4)).toEqual(["rank", "name", "score", "tb"]);
      expect(keys).not.toContain("rating");
      expect(keys).not.toContain("buchholz");
    }
  });

  it("keeps cross-table round and total columns while gating rating", () => {
    const withRating = buildCrossTableReport(snapshotWith(["rating"]), crossTable);
    const without = buildCrossTableReport(snapshotWith([]), crossTable);
    expect(withRating.columns.map((c) => c.key)).toContain("rating");
    expect(without.columns.map((c) => c.key)).not.toContain("rating");
    for (const table of [withRating, without]) {
      expect(table.columns.map((c) => c.key)).toContain("total");
      expect(table.columns.map((c) => c.label)).toContain("R1");
    }
  });
});

describe("exports honour the configuration", () => {
  it("emits only configured player columns in the players CSV", () => {
    const csv = buildExport("players", "csv", {
      snapshot: snapshotWith(["club"]),
      standings,
      crossTable,
    }).content;
    const header = csv.split("\n")[0] ?? "";
    expect(header).toContain("club");
    expect(header).not.toContain("rating");
    expect(header).not.toContain("federation");
    expect(header).not.toContain("registration_number");
  });

  it("keeps points and combined tie-break in the standings CSV", () => {
    const csv = buildExport("standings", "csv", {
      snapshot: snapshotWith([]),
      standings,
      crossTable,
    }).content;
    const header = csv.split("\n")[0] ?? "";
    expect(header).toContain("Pts.");
    expect(header).toContain("TB");
    expect(header).toContain("#");
    expect(header).not.toContain("Rating");
  });

  it("never emits organizer-only attributes or PII in exports", () => {
    for (const dataset of ["players", "standings", "cross-table"] as const) {
      const content = buildExport(dataset, "json", {
        snapshot: snapshotWith([...TOURNAMENT_PLAYER_FIELDS]),
        standings,
        crossTable,
      }).content;
      expect(content).not.toMatch(/gender|"dob"|external_id|email|phone/i);
    }
  });
});

describe("formatPlayerFieldValue", () => {
  it("renders an em dash for missing values but keeps 0", () => {
    expect(formatPlayerFieldValue(null)).toBe(MISSING_VALUE);
    expect(formatPlayerFieldValue("")).toBe(MISSING_VALUE);
    expect(formatPlayerFieldValue(0)).toBe("0");
  });
});
