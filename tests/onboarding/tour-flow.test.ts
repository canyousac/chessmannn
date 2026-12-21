import { describe, expect, it } from "vitest";
import { decideTourStep, placeOf, type TourSession } from "@/lib/onboarding/tour-flow";

const s = (p: Partial<TourSession>): TourSession => ({
  userId: "u",
  audience: "organizer",
  step: 0,
  replay: false,
  slug: null,
  noTournament: false,
  ...p,
});

describe("tour flow", () => {
  it("parses places", () => {
    expect(placeOf("/workspace/tournaments")).toEqual({ kind: "list" });
    expect(placeOf("/tournaments/open")).toEqual({ kind: "tournament", slug: "open" });
    expect(placeOf("/t/open")).toEqual({ kind: "public", slug: "open" });
  });
  it("asks to choose a tournament at check-in", () => {
    const d = decideTourStep(s({ step: 3 }), "/workspace/tournaments");
    expect(d.kind === "show" && d.view.selecting).toBe(true);
    expect(decideTourStep(s({ step: 3 }), "/tournaments/open")).toEqual({
      kind: "adopt",
      slug: "open",
    });
  });
  it("highlights real tabs inside the tournament", () => {
    const d = decideTourStep(s({ step: 3, slug: "open" }), "/tournaments/open");
    expect(d.kind === "show" && d.view.targets).toEqual(["tab-players"]);
    const r = decideTourStep(s({ step: 4, slug: "open" }), "/tournaments/open");
    expect(r.kind === "show" && r.view.targets).toEqual(["tab-rounds"]);
  });
  it("offers View Public Standings, then highlights the public table", () => {
    const d = decideTourStep(s({ step: 5, slug: "open" }), "/tournaments/open");
    expect(d.kind === "show" && d.view.buttons.map((b) => b.action)).toContain("view-public");
    const p = decideTourStep(s({ step: 5, slug: "open" }), "/t/open");
    expect(p.kind === "show" && p.view.targets).toEqual(["standings-table"]);
  });
  it("share step offers Back to Tournament on the public page", () => {
    const p = decideTourStep(s({ step: 6, slug: "open" }), "/t/open");
    expect(p.kind === "show" && p.view.buttons.map((b) => b.action)).toContain(
      "back-to-tournament",
    );
    const t = decideTourStep(s({ step: 6, slug: "open" }), "/tournaments/open");
    expect(t.kind === "show" && t.view.targets).toEqual(["share-public-page"]);
  });
  it("finishes anywhere", () => {
    const d = decideTourStep(s({ step: 7, slug: "open" }), "/t/open");
    expect(d.kind === "show" && d.view.buttons.at(-1)?.action).toBe("finish");
  });
});

describe("demo tournament", () => {
  it("maps demo routes and continues inside the demo", async () => {
    const { DEMO_SLUG } = await import("@/lib/onboarding/tour-flow");
    expect(placeOf(`/tournaments/${DEMO_SLUG}`)).toEqual({ kind: "tournament", slug: DEMO_SLUG });
    expect(placeOf(`/t/${DEMO_SLUG}`)).toEqual({ kind: "public", slug: DEMO_SLUG });
    const d = decideTourStep(s({ step: 3, slug: DEMO_SLUG }), `/tournaments/${DEMO_SLUG}`);
    expect(d.kind === "show" && d.view.targets).toEqual(["tab-players"]);
    expect(decideTourStep(s({ step: 3, noTournament: true }), "/workspace/tournaments")).toEqual({
      kind: "navigate",
      to: { kind: "tournament", slug: DEMO_SLUG, tab: "players" },
    });
  });
});
