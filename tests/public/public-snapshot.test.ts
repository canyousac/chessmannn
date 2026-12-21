import { describe, expect, it } from "vitest";
import { publicSlugSchema } from "@/services/public/public.schema";
import {
  buildPublicFacts,
  factsToStandingsInput,
  isPubliclyVisibleRound,
  isScoredRound,
} from "@/services/public/public.mappers";
import { rawFixture, snapshotFixture } from "./fixtures";

describe("public route slug validation", () => {
  it.each(["spring-open", "a", "open-2026-r1"])("accepts %s", (slug) => {
    expect(publicSlugSchema.parse({ slug }).slug).toBe(slug);
  });

  it.each(["", "Spring Open", "-lead", "trail-", "a--b", "../etc/passwd", "a".repeat(81)])(
    "rejects %s",
    (slug) => {
      expect(publicSlugSchema.safeParse({ slug }).success).toBe(false);
    },
  );
});

describe("public round visibility", () => {
  it("hides pending and unpublished paired rounds", () => {
    expect(isPubliclyVisibleRound("pending", null)).toBe(false);
    expect(isPubliclyVisibleRound("paired", null)).toBe(false);
  });

  it("shows published, in-progress and completed rounds", () => {
    expect(isPubliclyVisibleRound("paired", "2026-01-01T00:00:00Z")).toBe(true);
    expect(isPubliclyVisibleRound("in_progress", null)).toBe(true);
    expect(isPubliclyVisibleRound("completed", null)).toBe(true);
  });

  it("scores exactly the rounds it shows", () => {
    expect(isScoredRound("paired", null)).toBe(false);
    expect(isScoredRound("paired", "2026-01-01T00:00:00Z")).toBe(true);
  });
});

describe("buildPublicFacts", () => {
  const facts = buildPublicFacts(rawFixture());

  it("omits unpublished rounds", () => {
    expect(facts.rounds.map((r) => r.round_number)).toEqual([1, 2]);
  });

  it("exposes no PII fields on players", () => {
    for (const player of facts.players) {
      expect(Object.keys(player).sort()).toEqual([
        // club_name is a non-PII display attribute (Player display setting).
        "club_name",
        "federation",
        "id",
        "is_active",
        "name",
        "rating",
        "registration_number",
        "seed",
      ]);
    }
  });

  it("orders players by seed and boards by number", () => {
    expect(facts.players.map((p) => p.name)).toEqual(["Alice", "Bob, Jr", "=Carol", "Dave"]);
    expect(facts.rounds[0].pairings.map((p) => p.board_number)).toEqual([1, 2]);
  });

  it("resolves player names onto pairings and marks byes", () => {
    const bye = facts.rounds[1].pairings[1];
    expect(bye.is_bye).toBe(true);
    expect(bye.black_name).toBeNull();
    expect(facts.rounds[0].pairings[0].white_name).toBe("Alice");
  });

  it("feeds the unchanged standings engine with only visible rounds", () => {
    const input = factsToStandingsInput(facts);
    expect(input.rounds).toHaveLength(2);
    expect(input.tiebreakOrder).toEqual(["buchholz_cut1", "buchholz"]);
  });
});

describe("public snapshot contract", () => {
  const snapshot = snapshotFixture();

  it("derives standings and cross table on read", () => {
    expect(snapshot.standings.rows).toHaveLength(4);
    expect(snapshot.standings.rows[0].rank).toBe(1);
    expect(snapshot.crossTable.rows).toHaveLength(4);
  });

  it("is JSON-serializable end to end (no Maps cross the boundary)", () => {
    const roundTrip = JSON.parse(JSON.stringify(snapshot));
    expect(roundTrip.standings.rows).toEqual(snapshot.standings.rows);
    expect(roundTrip.crossTable).toEqual(snapshot.crossTable);
  });
});
