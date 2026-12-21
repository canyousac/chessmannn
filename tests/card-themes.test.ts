import { describe, expect, it } from "vitest";
import {
  ART_MATCH_THRESHOLD,
  artThemeColor,
  assignCardThemes,
  colorDistance,
} from "@/lib/events/card-themes";
import { CORNER_ART } from "@/lib/events/corner-art-manifest";

const cards = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}` }));

describe("artThemeColor", () => {
  it("returns the artwork's own colour for an earthy pick", () => {
    expect(artThemeColor("earthy_shapes", "#2563eb")).toBe("#a5a58d");
  });
  it("returns null only when the artwork already has the card's default colour", () => {
    expect(artThemeColor("curved_horizon", "#2563eb")).toBe("#27408b");
  });
  it("returns null for an unknown artwork id", () => {
    expect(artThemeColor("no_such_art", "#2563eb")).toBeNull();
  });
});

describe("assignCardThemes", () => {
  it("gives every card a unique colour, even with 25 cards", () => {
    const t = assignCardThemes(cards(25));
    expect(new Set(t.map((x) => x.color)).size).toBe(25);
  });
  it("allows chosen colour collisions without changing another card", () => {
    const before = assignCardThemes(cards(3));
    const t = assignCardThemes(cards(3), { t2: "#2563eb" });
    expect(t[2].color).toBe("#2563eb");
    expect(t[0]).toEqual(before[0]);
    expect(t[1]).toEqual(before[1]);
    expect(t[0].color).toBe("#2563eb");
    const repeated = assignCardThemes(cards(3), { t1: "#2563eb", t2: "#2563eb" });
    expect(repeated.map((theme) => theme.color)).toEqual(["#2563eb", "#2563eb", "#2563eb"]);
  });
  it("uses a matching artwork unrecoloured when one exists", () => {
    const [t] = assignCardThemes([{ id: "a" }], { a: "#f97316" });
    expect(colorDistance("#f97316", t.art.color)).toBeLessThanOrEqual(ART_MATCH_THRESHOLD);
    expect(t.recolor).toBe(false);
  });
  it("recolours art only when no artwork matches", () => {
    const [t] = assignCardThemes(
      [{ id: "a" }],
      { a: "#8b00ff" },
      CORNER_ART.filter((art) => art.collection === "existing"),
    );
    expect(t.recolor).toBe(true);
  });

  it("gives the same card position different designs in different events", () => {
    const names = new Set(
      Array.from(
        { length: 20 },
        (_, e) => assignCardThemes([{ id: `event${e}-first` }])[0].art.name,
      ),
    );
    expect(names.size).toBeGreaterThan(5);
  });
  it("keeps the same design for a tournament across refreshes", () => {
    const a = assignCardThemes(cards(8)).map((x) => x.art.name);
    const b = assignCardThemes(cards(8)).map((x) => x.art.name);
    expect(a).toEqual(b);
  });
  it("allows an explicit artwork collision without displacing other artwork", () => {
    const before = assignCardThemes(cards(8));
    const after = assignCardThemes(
      cards(8).map((card, i) => (i === 2 ? { ...card, art: before[0].art.name } : card)),
    );
    expect(after[2].art.name).toBe(before[0].art.name);
    after.forEach((theme, i) => {
      if (i !== 2) expect(theme).toEqual(before[i]);
    });
  });
  it("changing one card's design or colour leaves the other cards alone", () => {
    const base = assignCardThemes(cards(8));
    const art = assignCardThemes(
      cards(8).map((c, i) => (i === 2 ? { ...c, art: "green_hills" } : c)),
    );
    const col = assignCardThemes(cards(8), { t2: "#ec4899" });
    for (const next of [art, col]) {
      const moved = next.filter((x, i) => i !== 2 && x.art.name !== base[i].art.name).length;
      expect(moved).toBe(0);
      next.forEach((theme, i) => {
        if (i !== 2) expect(theme.color).toBe(base[i].color);
      });
    }
  });
  it("spreads automatic designs across many categories", () => {
    const cats = new Set(
      Array.from({ length: 30 }, (_, e) =>
        assignCardThemes(cards(6).map((c) => ({ id: `e${e}${c.id}` }))),
      ).flatMap((list) => list.map((x) => x.art.category)),
    );
    expect(cats.size).toBeGreaterThanOrEqual(10);
  });
  it("respects a manually chosen design", () => {
    const [t] = assignCardThemes([{ id: "a", art: "green_hills" }]);
    expect(t.art.name).toBe("green_hills");
  });
  it("rotates artwork when returning to a theme and preserves other cards", () => {
    const before = assignCardThemes(cards(3));
    const after = assignCardThemes(
      cards(3).map((card, i) => (i === 0 ? { ...card, artVariation: 1 } : card)),
    );
    expect(after[0].color).toBe("#2563eb");
    expect(after[0].art.name).not.toBe(before[0].art.name);
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(
      assignCardThemes(cards(3).map((card, i) => (i === 0 ? { ...card, artVariation: 1 } : card))),
    ).toEqual(after);
  });
});
