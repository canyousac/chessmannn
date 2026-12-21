import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolvePublicEventDisplayStatus } from "@/services/events/event-helpers";
import { buildPublicFacts } from "@/services/public/public.mappers";
import { rawFixture } from "../public/fixtures";

const eventRoute = readFileSync("src/routes/event.$slug.tsx", "utf8");
const tournamentRoute = readFileSync("src/routes/t.$slug.index.tsx", "utf8");
const mobileTournament = readFileSync(
  "src/components/public/mobile/PublicTournamentMobile.tsx",
  "utf8",
);

describe("public event result context", () => {
  it("derives event progress from its sections", () => {
    expect(
      resolvePublicEventDisplayStatus("published", [
        { status: "draft", num_rounds: 3, current_round: 0 },
      ]),
    ).toBe("published");
    expect(
      resolvePublicEventDisplayStatus("published", [
        { status: "draft", num_rounds: 3, current_round: 2 },
      ]),
    ).toBe("running");
    expect(
      resolvePublicEventDisplayStatus("published", [
        { status: "finished", num_rounds: 3, current_round: 3 },
      ]),
    ).toBe("closed");
  });

  it("projects optional parent event context without inventing it for standalone tournaments", () => {
    expect(buildPublicFacts(rawFixture()).tournament.event).toBeNull();
    const event = { name: "City Championship", slug: "city-championship" };
    const linked = rawFixture({ tournament: { ...rawFixture().tournament, event } });
    expect(buildPublicFacts(linked).tournament.event).toEqual(event);
  });

  it("removes event workflow copy and derives section status", () => {
    expect(eventRoute).not.toContain("{event.description}");
    expect(eventRoute).toContain("resolvePublicEventDisplayStatus(event.status, sections)");
    expect(eventRoute).toMatch(/<TournamentStatusBadge\s+tournament=\{s\}/);
  });

  it("shows parent-event navigation only when event context exists", () => {
    for (const source of [tournamentRoute, mobileTournament]) {
      expect(source).toContain("t.event ?");
      expect(source).toContain('to="/event/$slug"');
      expect(source).toContain("{t.event.name}");
      expect(source).not.toContain("Back to {t.event.name}");
      expect(source).toContain("<TournamentStatusBadge tournament={t} />");
      expect(source).toContain("<StatusPill status={t.status} />");
    }
  });
});
