/**
 * Phase 13 regression tests — Events & multi-section tournaments.
 *
 * Covers the pure logic behind event CRUD guards, section attachment,
 * shared registration, the public event snapshot shape, event reports, and
 * the schema/RLS contract expressed in the migration.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  aggregateEventStats,
  canDeleteEvent,
  deleteBlockedMessage,
  duplicateEventName,
  formatEventDates,
  pickChampion,
  planSharedRegistration,
  resolveSectionInfo,
  scoreboardFromPairings,
} from "@/services/events/event-helpers";
import {
  attachTournamentSchema,
  eventInputSchema,
  eventRegistrationSchema,
  updateEventSchema,
} from "@/services/events/events.schema";
import {
  buildEventSummaryReport,
  eventSummaryCsv,
  eventSummaryJson,
} from "@/lib/reports/event-reports";
import { tournamentInputSchema } from "@/services/tournament/tournaments.schema";
import type { EventSection } from "@/services/events/events.types";

const EVENT = {
  name: "Hyderabad Chess Festival 2026",
  slug: "hyderabad-chess-festival-2026",
  venue: "HICC",
  city: "Hyderabad",
  country: "India",
  start_date: "2026-01-10",
  end_date: "2026-01-18",
};

function section(over: Partial<EventSection> = {}): EventSection {
  return {
    id: over.id ?? "t1",
    name: over.name ?? "Rapid Open",
    slug: over.slug ?? "rapid-open",
    status: over.status ?? "running",
    num_rounds: over.num_rounds ?? 7,
    pairing_system: over.pairing_system ?? "dutch_swiss",
    is_public: over.is_public ?? true,
    current_round: over.current_round ?? 2,
    player_count: over.player_count ?? 24,
    venue: over.venue ?? null,
    start_date: over.start_date ?? null,
    end_date: over.end_date ?? null,
    created_at: over.created_at ?? "2026-01-01T00:00:00Z",
  } as EventSection;
}

describe("event CRUD guards", () => {
  it("validates and normalizes event input", () => {
    const parsed = eventInputSchema.parse({ name: "  Spring Open  ", status: "draft" });
    expect(parsed.name).toBe("Spring Open");
    expect(parsed.status).toBe("draft");
  });

  it("rejects an end date before the start date", () => {
    expect(() =>
      eventInputSchema.parse({ name: "Bad", start_date: "2026-02-02", end_date: "2026-02-01" }),
    ).toThrow();
  });

  it("allows partial updates", () => {
    const parsed = updateEventSchema.parse({
      id: "11111111-1111-4111-8111-111111111111",
      patch: { venue: "New Hall" },
    });
    expect(parsed.patch.venue).toBe("New Hall");
  });

  it("only deletes empty events", () => {
    expect(canDeleteEvent(0)).toBe(true);
    expect(canDeleteEvent(3)).toBe(false);
    expect(deleteBlockedMessage("Festival", 0)).toBeNull();
    expect(deleteBlockedMessage("Festival", 2)).toMatch(/2 section/);
  });

  it("names duplicates without colliding", () => {
    expect(duplicateEventName("Festival", ["Festival"])).toBe("Festival (copy)");
    expect(duplicateEventName("Festival", ["Festival", "Festival (copy)"])).toBe(
      "Festival (copy 2)",
    );
  });
});

describe("section attachment and inheritance", () => {
  it("inherits venue and dates from the event when the section has none", () => {
    const info = resolveSectionInfo(EVENT, section());
    expect(info.venue).toBe("HICC");
    expect(info.start_date).toBe("2026-01-10");
    expect(info.inherited.venue).toBe(true);
  });

  it("lets a section override inherited information", () => {
    const info = resolveSectionInfo(EVENT, section({ venue: "Hall B", start_date: "2026-01-12" }));
    expect(info.venue).toBe("Hall B");
    expect(info.inherited.venue).toBe(false);
    expect(info.start_date).toBe("2026-01-12");
    expect(info.end_date).toBe("2026-01-18");
  });

  it("resolves standalone tournaments with no event", () => {
    const info = resolveSectionInfo(null, section({ venue: "Club room" }));
    expect(info.venue).toBe("Club room");
    expect(info.inherited.venue).toBe(false);
  });

  it("accepts an attach payload and keeps event_id optional on tournaments", () => {
    expect(() =>
      attachTournamentSchema.parse({
        event_id: "11111111-1111-4111-8111-111111111111",
        tournament_id: "22222222-2222-4222-8222-222222222222",
      }),
    ).not.toThrow();

    const standalone = tournamentInputSchema.parse({ name: "Club Championship", num_rounds: 5 });
    expect(standalone.event_id ?? null).toBeNull();

    const asSection = tournamentInputSchema.parse({
      name: "Blitz Open",
      num_rounds: 9,
      event_id: "11111111-1111-4111-8111-111111111111",
    });
    expect(asSection.event_id).toBe("11111111-1111-4111-8111-111111111111");
  });
});

describe("shared registration", () => {
  it("enrolls each selected player into each selected section exactly once", () => {
    const plan = planSharedRegistration(["rapid", "blitz"], ["p1", "p2"], []);
    expect(plan.rows).toHaveLength(4);
    expect(plan.skipped).toBe(0);
    expect(plan.perSection.map((s) => s.tournament_id)).toEqual(["rapid", "blitz"]);
  });

  it("never duplicates an existing enrollment", () => {
    const plan = planSharedRegistration(
      ["rapid", "blitz"],
      ["p1", "p2", "p1"],
      [{ tournament_id: "rapid", player_id: "p1" }],
    );
    expect(plan.rows).toEqual([
      { tournament_id: "rapid", player_id: "p2" },
      { tournament_id: "blitz", player_id: "p1" },
      { tournament_id: "blitz", player_id: "p2" },
    ]);
    expect(plan.skipped).toBe(1);
  });

  it("validates the registration payload", () => {
    expect(() =>
      eventRegistrationSchema.parse({
        event_id: "11111111-1111-4111-8111-111111111111",
        player_ids: [],
        tournament_ids: ["22222222-2222-4222-8222-222222222222"],
      }),
    ).toThrow();
  });
});

describe("event statistics and reports", () => {
  const stats = [
    { tournament_id: "t1", status: "finished", players: 24, games: 84, champion: "A" },
    { tournament_id: "t2", status: "running", players: 30, games: 45, champion: "B" },
    { tournament_id: "t3", status: "draft", players: 0, games: 0, champion: null },
  ];

  it("aggregates dashboard counters", () => {
    const totals = aggregateEventStats(stats);
    expect(totals).toMatchObject({
      sections: 3,
      players: 54,
      games: 129,
      completedSections: 1,
      activeSections: 1,
    });
  });

  it("counts games and scores from raw pairings without the standings engine", () => {
    const board = scoreboardFromPairings([
      {
        round_number: 1,
        pairings: [
          {
            white_player_id: "a",
            black_player_id: "b",
            is_bye: false,
            results: [{ white_score: 1 }],
          },
          {
            white_player_id: "c",
            black_player_id: null,
            is_bye: true,
            results: [{ white_score: 1 }],
          },
          { white_player_id: "d", black_player_id: "e", is_bye: false, results: null },
        ],
      },
    ]);
    expect(board.games).toBe(1);
    expect(board.scores.get("a")).toBe(1);
    expect(board.scores.get("b")).toBe(0);
    expect(board.scores.get("c")).toBe(1);
    expect(board.scores.has("d")).toBe(false);
  });

  it("reports tied champions together", () => {
    const names = new Map([
      ["a", "Ann"],
      ["b", "Bob"],
    ]);
    expect(
      pickChampion(
        new Map([
          ["a", 5],
          ["b", 5],
        ]),
        names,
      ),
    ).toBe("Ann / Bob");
    expect(pickChampion(new Map(), names)).toBeNull();
  });

  it("builds a summary report with one row per section", () => {
    const table = buildEventSummaryReport({
      event: EVENT,
      sections: [section(), section({ id: "t2", name: "Blitz Open", slug: "blitz-open" })],
    });
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0][0]).toBe("Rapid Open");
    expect(table.title).toContain("Event Summary");
  });

  it("exports CSV and JSON", () => {
    const input = { event: EVENT, sections: [section()] };
    const csv = eventSummaryCsv(input);
    expect(csv.filename).toBe("hyderabad-chess-festival-2026-event-summary.csv");
    expect(csv.content).toContain("Rapid Open");

    const json = eventSummaryJson(input);
    const parsed = JSON.parse(json.content);
    expect(parsed.sections[0].slug).toBe("rapid-open");
    expect(parsed.sections[0].venue).toBe("HICC");
  });

  it("formats event date ranges", () => {
    expect(formatEventDates(null, null)).toBe("Dates TBC");
    expect(formatEventDates("2026-01-10", "2026-01-10")).toContain("2026");
    expect(formatEventDates("2026-01-10", "2026-01-18")).toContain("–");
  });
});

describe("permissions and RLS contract", () => {
  const sql = readFileSync(
    resolve(process.cwd(), "db/migrations/20260729001500_events.sql"),
    "utf8",
  );

  it("enables RLS and grants the events table", () => {
    expect(sql).toMatch(/alter table public\.events enable row level security/i);
    expect(sql).toMatch(/grant select, insert, update, delete on public\.events to authenticated/i);
    expect(sql).toMatch(/grant all on public\.events to service_role/i);
  });

  it("scopes writes to organization members and only exposes non-draft events to anon", () => {
    expect(sql).toMatch(/is_org_member/);
    expect(sql).toMatch(/grant select on public\.events to anon/i);
    expect(sql.toLowerCase()).toContain("status <> 'draft'");
  });

  it("adds event_id to tournaments as a nullable column so standalone tournaments still work", () => {
    expect(sql).toMatch(/alter table public\.tournaments\s+add column .*event_id uuid/is);
    expect(sql).not.toMatch(/event_id uuid not null/i);
  });
});
