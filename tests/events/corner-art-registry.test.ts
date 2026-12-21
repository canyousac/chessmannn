import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORNER_ART } from "@/lib/events/corner-art-manifest";
import { cornerArtUrl, resolveCornerArt } from "@/lib/events/corner-art";
import {
  CORNER_ART_CATEGORIES,
  filterCornerArt,
  validArtOverrides,
} from "@/lib/events/corner-art-selection";

describe("categorized corner art registry", () => {
  it("discovers every SVG once with collision-safe public paths", () => {
    function files(dir: string): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? files(join(dir, entry.name))
          : entry.name.endsWith(".svg")
            ? [join(dir, entry.name).replace(/^public/, "")]
            : [],
      );
    }
    expect(CORNER_ART.map((art) => art.path).sort()).toEqual(files("public/corner-art").sort());
    expect(new Set(CORNER_ART.map((art) => art.id)).size).toBe(170);
    for (const art of CORNER_ART)
      expect(readFileSync(`public${art.path}`, "utf8")).toContain("<svg");
  });
  it("provides All, Existing Designs and twelve categories of ten", () => {
    expect(CORNER_ART_CATEGORIES).toHaveLength(18);
    expect(CORNER_ART_CATEGORIES[0].count).toBe(170);
    expect(CORNER_ART_CATEGORIES[1]).toEqual({
      id: "existing",
      label: "Existing Designs",
      count: 50,
    });
    expect(CORNER_ART_CATEGORIES.find((category) => category.id === "nature")?.count).toBe(120);
    expect(
      CORNER_ART_CATEGORIES.filter((category) => /^0[1-9]-|^1[012]-/.test(category.id)).map(
        (category) =>
          filterCornerArt(category.id, "").filter((art) => art.collection === "nature").length,
      ),
    ).toEqual(Array(12).fill(10));
  });
  it("assigns all fifty existing artworks exactly one visual category", () => {
    const existing = CORNER_ART.filter((art) => art.collection === "existing");
    expect(existing).toHaveLength(50);
    expect(
      existing.every((art) => art.category !== "other-designs" && !art.category.includes("/")),
    ).toBe(true);
    expect(
      filterCornerArt("12-landscapes-natural-scenery", "").filter(
        (art) => art.collection === "existing",
      ),
    ).toHaveLength(11);
    expect(filterCornerArt("04-orange-autumn-nature", "sunset rays").map((art) => art.id)).toEqual([
      "sunset_rays",
    ]);
    expect(filterCornerArt("existing", "")).toHaveLength(50);
    expect(filterCornerArt("nature", "")).toHaveLength(120);
    expect(resolveCornerArt("sunrise_landscape", 0).category).toBe("12-landscapes-natural-scenery");
  });
  it("filters categories and searches filenames and display names", () => {
    expect(filterCornerArt("01-green-nature-foliage", "")).toHaveLength(17);
    expect(filterCornerArt("all", "fern_garden.svg").map((art) => art.id)).toEqual([
      "01-green-nature-foliage/fern_garden",
    ]);
    expect(filterCornerArt("all", " FERN GARDEN ")).toHaveLength(1);
    expect(filterCornerArt("existing", "fern garden")).toHaveLength(0);
  });
  it("preserves legacy names and distinguishes repeated filenames in nested paths", () => {
    expect(cornerArtUrl("desert_dunes")).toBe(
      "/corner-art/12-landscapes-natural-scenery/existing/desert_dunes.svg",
    );
    expect(cornerArtUrl("/corner-art/desert_dunes.svg")).toBe(cornerArtUrl("desert_dunes"));
    expect(resolveCornerArt("/corner-art/desert_dunes.svg", 0).id).toBe("desert_dunes");
    expect(cornerArtUrl("12-landscapes-natural-scenery/desert_dunes")).toBe(
      "/corner-art/12-landscapes-natural-scenery/desert_dunes.svg",
    );
    expect(resolveCornerArt("green_hills", 99).id).toBe("green_hills");
    expect(resolveCornerArt("/corner-art/01-green-nature-foliage/fern_garden.svg", 0).id).toBe(
      "01-green-nature-foliage/fern_garden",
    );
  });
  it("keeps all 170 files inside categories with unchanged original filenames", () => {
    expect(readdirSync("public/corner-art").filter((name) => name.endsWith(".svg"))).toEqual([]);
    expect(CORNER_ART.every((art) => art.path.split("/").length >= 4)).toBe(true);
    for (const art of CORNER_ART.filter((entry) => entry.collection === "existing")) {
      expect(art.filename).toBe(`${art.id}.svg`);
    }
  });
  it("restores only valid device artwork choices", () => {
    expect(
      validArtOverrides({
        old: "green_hills",
        new: "01-green-nature-foliage/fern_garden",
        invalid: "missing",
        malformed: 5,
      }),
    ).toEqual({ old: "green_hills", new: "01-green-nature-foliage/fern_garden" });
  });
});
