/**
 * Tournament card corner artwork and status-pill colour helpers.
 *
 * Cards use the generated registry, retaining legacy root-level artwork keys.
 */
import { CORNER_ART, type CornerArtEntry } from "./corner-art-manifest";

export const CORNER_ART_MAX_WIDTH = 150;
export const CORNER_ART_MAX_HEIGHT = 92;
export const PILL_DARK_INK = "#17181a";
export const PILL_LIGHT_INK = "#ffffff";
/** Colours brighter than this (0–255 perceived luminance) get dark pill text. */
export const PILL_LUMINANCE_THRESHOLD = 165;

export function cornerArtUrl(name: string): string {
  return (
    CORNER_ART.find(
      (art) => art.id === name || art.path === name || `/corner-art/${art.id}.svg` === name,
    )?.path ?? `/corner-art/${name}.svg`
  );
}

/** Named artwork when it exists, otherwise an index-based pick from the registry. */
export function resolveCornerArt(
  art: string | null | undefined,
  index: number,
  list: readonly CornerArtEntry[] = CORNER_ART,
): CornerArtEntry {
  const named = art
    ? list.find((a) => a.name === art || a.path === art || `/corner-art/${a.id}.svg` === art)
    : undefined;
  if (named) return named;
  const n = list.length;
  return list[((Math.trunc(index) % n) + n) % n];
}

/** Share of the 150×92 corner box that tightly-cropped nature artwork fills. */
export const NATURE_ART_FILL = 0.9;

/**
 * Rendered size for corner artwork.
 * - Existing designs: half the viewBox, scaled down to fit 150×92; never upscaled.
 * - Nature designs have tight viewBoxes, so they scale (up or down) to fill
 *   90% of the corner box while keeping their aspect ratio.
 * Invalid dimensions fall back to the full box rather than throwing.
 */
export function cornerArtSize(
  viewBoxWidth: number,
  viewBoxHeight: number,
  collection: "existing" | "nature" = "existing",
) {
  if (
    !(viewBoxWidth > 0) ||
    !(viewBoxHeight > 0) ||
    !Number.isFinite(viewBoxWidth * viewBoxHeight)
  ) {
    return { width: CORNER_ART_MAX_WIDTH, height: CORNER_ART_MAX_HEIGHT };
  }
  if (collection === "nature") {
    const scale = Math.min(
      (CORNER_ART_MAX_WIDTH * NATURE_ART_FILL) / viewBoxWidth,
      (CORNER_ART_MAX_HEIGHT * NATURE_ART_FILL) / viewBoxHeight,
    );
    return {
      width: Math.max(1, Math.round(viewBoxWidth * scale)),
      height: Math.max(1, Math.round(viewBoxHeight * scale)),
    };
  }
  const w = viewBoxWidth / 2;
  const h = viewBoxHeight / 2;
  const scale = Math.min(1, CORNER_ART_MAX_WIDTH / w, CORNER_ART_MAX_HEIGHT / h);
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

/** "green_hills" → "Green Hills". */
export function cornerArtTitle(name: string): string {
  return name
    .split(/[_-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

function encode(v: number): number {
  const c = Math.min(1, Math.max(0, v));
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

/** Parses `#rrggbb` or `oklch(L C H)` into sRGB 0–255. */
export function colorToRgb(color: string): [number, number, number] | null {
  const value = color.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = hex[1];
    return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16)) as [number, number, number];
  }
  const ok = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/i.exec(value);
  if (!ok) return null;
  const L = Number(ok[1]);
  const C = Number(ok[2]);
  const H = (Number(ok[3]) * Math.PI) / 180;
  const a = C * Math.cos(H);
  const b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Perceived luminance on a 0–255 scale (0.299R + 0.587G + 0.114B). */
export function colorLuminance(color: string): number | null {
  const rgb = colorToRgb(color);
  if (!rgb) return null;
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
}

/** Text colour for a solid status pill filled with `color`. */
export function pillInk(color: string): string {
  const lum = colorLuminance(color);
  return lum !== null && lum > PILL_LUMINANCE_THRESHOLD ? PILL_DARK_INK : PILL_LIGHT_INK;
}

/** `#rrggbb` (lower-case) for a hex or oklch colour; null when unparseable. */
export function colorToHex(color: string): string | null {
  const rgb = colorToRgb(color);
  return rgb ? `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}` : null;
}

export function hexToHsl(hex: string): [h: number, s: number, l: number] {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  let h = 0;
  let s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return `#${[f(0), f(8), f(4)]
    .map((x) =>
      Math.round(x * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const FILL_RE = /(fill|stroke)="(#[0-9a-fA-F]{6})"/g;

/**
 * Moves an artwork onto `color` while keeping its tonal relationships: each fill
 * keeps its lightness/saturation offset from the base shade, with a softened hue
 * offset. Returns the SVG unchanged when `color` is the base shade.
 */
export function recolorSvg(svg: string, base: string, color: string): string {
  const target = color.toLowerCase();
  const baseHex = base.toLowerCase();
  if (target === baseHex) return svg;
  const [h, s, l] = hexToHsl(target);
  const [bh, bs, bl] = hexToHsl(baseHex);
  const map = new Map<string, string>();
  for (const [, , raw] of svg.matchAll(FILL_RE)) {
    const fill = raw.toLowerCase();
    if (map.has(fill)) continue;
    const [fh, fs, fl] = hexToHsl(fill);
    const dh = ((fh - bh + 540) % 360) - 180;
    map.set(
      fill,
      hslToHex(
        (h + dh * 0.3 + 360) % 360,
        clamp(s * (bs ? fs / bs : 1), 0.05, 1),
        clamp(l + (fl - bl), 0.1, 0.93),
      ),
    );
  }
  return svg.replace(
    FILL_RE,
    (m, paint: string, c: string) => `${paint}="${map.get(c.toLowerCase()) ?? c}"`,
  );
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
