import { describe, expect, it } from "vitest";
import {
  colorToHex,
  cornerArtSize,
  hexToHsl,
  recolorSvg,
  cornerArtTitle,
  pillInk,
  resolveCornerArt,
  PILL_DARK_INK,
  PILL_LIGHT_INK,
} from "@/lib/events/corner-art";
import { CORNER_ART } from "@/lib/events/corner-art-manifest";

describe("corner art", () => {
  it("retains 50 existing designs and adds 120 new artworks", () => {
    expect(CORNER_ART).toHaveLength(170);
    expect(CORNER_ART.filter((art) => art.collection === "existing")).toHaveLength(50);
  });

  it("uses the named artwork when the tournament has one", () => {
    expect(resolveCornerArt("green_hills", 7).name).toBe("green_hills");
  });

  it("picks by index modulo the collection size when art is missing or unknown", () => {
    expect(resolveCornerArt(undefined, 3).name).toBe(CORNER_ART[3].name);
    expect(resolveCornerArt(null, 173).name).toBe(CORNER_ART[3].name);
    expect(resolveCornerArt("no_such_art", 170).name).toBe(CORNER_ART[0].name);
  });

  it("renders at half the viewBox when that already fits", () => {
    expect(cornerArtSize(240, 160)).toEqual({ width: 120, height: 80 });
  });

  it("scales down proportionally to stay within 150×92", () => {
    expect(cornerArtSize(250, 190)).toEqual({ width: 121, height: 92 });
    expect(cornerArtSize(400, 100)).toEqual({ width: 150, height: 38 });
  });

  it("never upscales small artwork", () => {
    expect(cornerArtSize(100, 60)).toEqual({ width: 50, height: 30 });
  });

  it("names demo tournaments from the file name", () => {
    expect(cornerArtTitle("green_hills")).toBe("Green Hills");
  });
});

describe("status pill text colour", () => {
  it("uses dark text on light colours (luminance above 165)", () => {
    expect(pillInk("#f8bf18")).toBe(PILL_DARK_INK);
    expect(pillInk("#fde68a")).toBe(PILL_DARK_INK);
  });

  it("uses white text on darker colours", () => {
    expect(pillInk("#3e60d5")).toBe(PILL_LIGHT_INK);
    expect(pillInk("oklch(0.572 0.216 292)")).toBe(PILL_LIGHT_INK);
  });

  it("switches at the 165 threshold", () => {
    // #a5a5a5 → 165 exactly (not above) → white; #a6a6a6 → 166 → dark
    expect(pillInk("#a5a5a5")).toBe(PILL_LIGHT_INK);
    expect(pillInk("#a6a6a6")).toBe(PILL_DARK_INK);
  });
});

describe("artwork recolouring", () => {
  const svg = '<svg><path fill="#4ec68e"/><path fill="#1aa160"/><path fill="#4EC68E"/></svg>';

  it("recolours stroke-only nature art while preserving transparent fills", () => {
    expect(recolorSvg('<path fill="none" stroke="#4ec68e"/>', "#4ec68e", "#2563eb")).toBe(
      '<path fill="none" stroke="#2563eb"/>',
    );
  });

  it("leaves the artwork untouched in its original colour", () => {
    expect(recolorSvg(svg, "#4ec68e", "#4EC68E")).toBe(svg);
  });

  it("maps the base shade onto the chosen colour", () => {
    const out = recolorSvg(svg, "#4ec68e", "#2563eb");
    expect(out.match(/fill="(#[0-9a-f]{6})"/g)?.[0]).toBe('fill="#2563eb"');
    expect(out).not.toContain("#4ec68e");
    expect(out).not.toContain("#1aa160");
  });

  it("keeps other shades darker or lighter than the base, as in the original", () => {
    const out = recolorSvg(svg, "#4ec68e", "#2563eb");
    const second = /fill="(#[0-9a-f]{6})"/g;
    const fills = [...out.matchAll(second)].map((m) => m[1]);
    expect(hexToHsl(fills[1])[2]).toBeLessThan(hexToHsl(fills[0])[2]);
  });

  it("converts oklch card colours to hex for the picker", () => {
    expect(colorToHex("#ABCDEF")).toBe("#abcdef");
    expect(colorToHex("oklch(0.648 0.191 257)")).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("corner art sizing by collection", () => {
  it("keeps existing designs at their original size", () => {
    expect(cornerArtSize(240, 166, "existing")).toEqual({ width: 120, height: 83 });
    expect(cornerArtSize(240, 166)).toEqual({ width: 120, height: 83 });
  });

  it("scales small nature designs up to 90% of the 150×92 corner", () => {
    // 90×64 viewBox previously rendered at 45×32
    expect(cornerArtSize(90, 64, "nature")).toEqual({ width: 116, height: 83 });
  });

  it("preserves aspect ratio for very wide and very tall nature art", () => {
    expect(cornerArtSize(300, 30, "nature")).toEqual({ width: 135, height: 14 });
    expect(cornerArtSize(20, 100, "nature")).toEqual({ width: 17, height: 83 });
  });

  it("never exceeds the corner box for any registered artwork", () => {
    for (const art of CORNER_ART) {
      const s = cornerArtSize(art.width, art.height, art.collection);
      expect(s.width).toBeLessThanOrEqual(150);
      expect(s.height).toBeLessThanOrEqual(92);
    }
  });

  it("gives every nature design a comparable visual size", () => {
    for (const art of CORNER_ART.filter((a) => a.collection === "nature")) {
      const s = cornerArtSize(art.width, art.height, art.collection);
      expect(s.width >= 134 || s.height >= 82).toBe(true);
    }
  });

  it("falls back safely on invalid dimensions", () => {
    expect(cornerArtSize(0, 50, "nature")).toEqual({ width: 150, height: 92 });
    expect(cornerArtSize(Number.NaN, 50)).toEqual({ width: 150, height: 92 });
  });

  it("keeps saved legacy names resolving to the same artwork", () => {
    expect(resolveCornerArt("green_hills", 0).collection).toBe("existing");
    const nature = CORNER_ART.find((a) => a.collection === "nature")!;
    expect(resolveCornerArt(nature.name, 0).id).toBe(nature.id);
    expect(resolveCornerArt(nature.path, 0).id).toBe(nature.id);
  });
});
