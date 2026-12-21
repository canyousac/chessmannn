import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  COUNTED_EVENT_STATUSES,
  COUNTED_TOURNAMENT_STATUSES,
  buildSeries,
  groupByMonth,
  recordMonthKey,
  resolvePeriodRange,
  type DatedRecord,
} from "@/services/dashboard/dashboard-helpers";

const NOW = new Date("2026-08-08T18:00:00.000Z");

function rec(p: Partial<DatedRecord> & { id: string; status: string }): DatedRecord {
  return { start_date: null, created_at: "2026-08-01T00:00:00.000Z", ...p };
}

describe("dashboard period ranges", () => {
  it("last-6-months keeps every calendar month including empty ones", () => {
    const range = resolvePeriodRange("last-6-months", NOW, "Asia/Kolkata");
    expect(range.keys).toEqual(["2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08"]);
  });

  it("last-month is exactly the previous month", () => {
    expect(resolvePeriodRange("last-month", NOW, "UTC").keys).toEqual(["2026-07"]);
  });

  it("this-year spans January through the current month", () => {
    expect(resolvePeriodRange("this-year", NOW, "UTC").keys).toHaveLength(8);
  });

  it("uses the viewer timezone for the current month near midnight", () => {
    const midnightIst = new Date("2026-08-31T19:00:00.000Z"); // 2026-09-01 00:30 IST
    expect(resolvePeriodRange("this-month", midnightIst, "Asia/Kolkata").keys).toEqual(["2026-09"]);
    expect(resolvePeriodRange("this-month", midnightIst, "UTC").keys).toEqual(["2026-08"]);
  });
});

describe("month attribution", () => {
  it("prefers start_date and never timezone-shifts a date-only value", () => {
    expect(recordMonthKey("2026-03-01", "2026-04-20T00:00:00.000Z", "Asia/Kolkata")).toBe(
      "2026-03",
    );
    expect(recordMonthKey("2026-03-31", "2026-04-20T00:00:00.000Z", "UTC")).toBe("2026-03");
  });

  it("falls back to created_at in the viewer timezone", () => {
    expect(recordMonthKey(null, "2026-07-31T19:00:00.000Z", "Asia/Kolkata")).toBe("2026-08");
    expect(recordMonthKey(null, "2026-07-31T19:00:00.000Z", "UTC")).toBe("2026-07");
  });
});

describe("participation series", () => {
  it("keeps zero-activity months and counts distinct players", () => {
    const range = resolvePeriodRange("last-3-months", NOW, "UTC");
    const events = groupByMonth(
      [rec({ id: "e1", status: "published", start_date: "2026-06-10" })],
      COUNTED_EVENT_STATUSES,
      range,
      "UTC",
    );
    const tournaments = groupByMonth(
      [
        rec({ id: "t1", status: "finished", start_date: "2026-08-02" }),
        rec({ id: "t2", status: "running", start_date: "2026-08-20" }),
      ],
      COUNTED_TOURNAMENT_STATUSES,
      range,
      "UTC",
    );
    // Player A plays both August tournaments -> counted once.
    const players = new Map([["2026-08", new Set(["A", "B"])]]);
    const series = buildSeries(range, events, tournaments, players);

    expect(series.map((p) => p.key)).toEqual(["2026-06", "2026-07", "2026-08"]);
    expect(series[1]).toMatchObject({ events: 0, tournaments: 0, players: 0, shortMonth: "Jul" });
    expect(series[2]).toMatchObject({ events: 0, tournaments: 2, players: 2 });
    expect(series.reduce((s, p) => s + p.events, 0)).toBe(1);
  });
});

describe("player participation semantics", () => {
  it("F. EVENTS counts organization events in range (drafts included, archived not)", () => {
    const range = resolvePeriodRange("last-6-months", NOW, "Asia/Kolkata");
    const events = groupByMonth(
      [
        rec({ id: "unpuzzle-event", status: "draft", start_date: "2026-07-14" }),
        rec({ id: "vishal-chess-events", status: "published", start_date: "2026-08-02" }),
        rec({ id: "old", status: "archived", start_date: "2026-08-02" }),
      ],
      COUNTED_EVENT_STATUSES,
      range,
      "Asia/Kolkata",
    );
    const series = buildSeries(range, events, new Map(), new Map());
    expect(series.reduce((s, p) => s + p.events, 0)).toBe(2);
  });

  it("G. TOURNAMENTS/PLAYERS keep tournament_players distinct-roster semantics", () => {
    const range = resolvePeriodRange("last-6-months", NOW, "Asia/Kolkata");
    const tournaments = groupByMonth(
      [rec({ id: "unpuzzle", status: "finished", start_date: "2026-08-02" })],
      COUNTED_TOURNAMENT_STATUSES,
      range,
      "Asia/Kolkata",
    );
    const players = new Map([["2026-08", new Set(["p1", "p2", "p3", "p4", "p5", "p6"])]]);
    const series = buildSeries(range, new Map(), tournaments, players);
    expect(series.reduce((s, p) => s + p.tournaments, 0)).toBe(1);
    expect(series.at(-1)?.players).toBe(6);
  });
});

describe("B. organization scoping of dashboard queries", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/services/dashboard/dashboard.functions.ts"),
    "utf8",
  );

  it("resolves the organization server-side and never trusts client input", () => {
    expect(source).toContain("getCurrentOrganization(context)");
    expect(source).not.toMatch(/data\.organizationId/);
  });

  it("filters both events and tournaments by the resolved organization id", () => {
    const filters = source.match(/\.eq\("organization_id", org\.id\)/g) ?? [];
    expect(filters.length).toBeGreaterThanOrEqual(2);
  });

  it("uses the RLS-bound authenticated client, not the admin client", () => {
    expect(source).toContain("requireSupabaseAuth");
    expect(source).not.toContain("supabaseAdmin");
  });
});
