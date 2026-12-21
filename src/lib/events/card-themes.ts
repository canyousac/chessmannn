/**
 * Theme assignment for tournament cards: defaults get a unique colour, and
 * the corner artwork whose own dominant colour best matches it. Only when no
 * artwork is close enough is a fallback artwork recoloured to the theme.
 * Pure and deterministic (same input → same output) so SSR and client agree.
 */
import { colorToHex, colorToRgb, hexToHsl, hslToHex, resolveCornerArt } from "./corner-art";
import { CORNER_ART, type CornerArtEntry } from "./corner-art-manifest";

/** Card theme palette, in assignment order (also the picker swatches). */
export const CARD_THEME_PALETTE = [
  "#2563eb",
  "#16a34a",
  "#ef4444",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#0ea5e9",
  "#14b8a6",
  "#f97316",
  "#64748b",
] as const;

/** OKLab distance under which an artwork counts as matching a theme colour. */
export const ART_MATCH_THRESHOLD = 0.09;
/** OKLab distance under which two card colours count as the same colour. */
export const SAME_COLOR_THRESHOLD = 0.02;

export type CardThemeInput = {
  id: string;
  color?: string | null;
  art?: string | null;
  /** Device-local visit number for the current colour; advances only on a theme change. */
  artVariation?: number;
};

export type CardTheme = {
  /** Final card colour (#rrggbb); explicit choices may repeat. */
  color: string;
  /** Colour the card gets without a device override (for the "original" swatch). */
  defaultColor: string;
  art: CornerArtEntry;
  /** True when the artwork must be recoloured to `color`; false shows the file as-is. */
  recolor: boolean;
};

/** Artwork-only overrides never participate in theme or design assignment. */
export function artworkColor(theme: CardTheme, override?: string): string {
  return (override && colorToHex(override)) || (theme.recolor ? theme.color : theme.art.base);
}

const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export function hexToOklab(hex: string): [number, number, number] {
  const rgb = colorToRgb(hex) ?? [0, 0, 0];
  const [r, g, b] = rgb.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363015264 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function colorDistance(a: string, b: string): number {
  const x = hexToOklab(a);
  const y = hexToOklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** Closest artwork to `color`, preferring artworks no other card uses yet. */
export function bestArtFor(
  color: string,
  used: ReadonlySet<string> = new Set(),
  list: readonly CornerArtEntry[] = CORNER_ART,
): { art: CornerArtEntry; distance: number } | null {
  let best: { art: CornerArtEntry; distance: number } | null = null;
  for (const art of list) {
    if (used.has(art.name)) continue;
    const distance = colorDistance(color, art.color);
    if (!best || distance < best.distance) best = { art, distance };
  }
  return best;
}

function generatedColor(n: number): string {
  // Golden-angle hue steps give well-separated extra colours past the palette.
  const [h0] = hexToHsl(CARD_THEME_PALETTE[0]);
  return hslToHex((h0 + n * 137.508) % 360, 0.68, 0.5);
}

function isTaken(color: string, taken: readonly string[]) {
  return taken.some((t) => colorDistance(t, color) < SAME_COLOR_THRESHOLD);
}

function nextFreeColor(taken: readonly string[]): string {
  for (const c of CARD_THEME_PALETTE) if (!isTaken(c, taken)) return c;
  for (let n = 1; n < 1000; n++) {
    const c = generatedColor(n);
    if (!isTaken(c, taken)) return c;
  }
  return generatedColor(taken.length);
}

/**
 * Defaults are allocated before overrides. Explicit choices never reserve a
 * colour or artwork on another card, so edits cannot cascade through the list.
 */
export function assignCardThemes(
  cards: readonly CardThemeInput[],
  overrides: Readonly<Record<string, string>> = {},
  list: readonly CornerArtEntry[] = CORNER_ART,
): CardTheme[] {
  const n = cards.length;
  const colors: (string | null)[] = new Array(n).fill(null);
  const defaults: string[] = new Array(n).fill("");

  // Pass 1: preferred colour without overrides → defaultColor.
  const defTaken: string[] = [];
  cards.forEach((c, i) => {
    const wanted =
      (c.color && colorToHex(c.color)) || CARD_THEME_PALETTE[i % CARD_THEME_PALETTE.length];
    const pick = isTaken(wanted, defTaken) ? nextFreeColor(defTaken) : wanted;
    defaults[i] = pick;
    defTaken.push(pick);
  });

  // Pass 2: apply each override independently; intentional collisions are allowed.
  cards.forEach((c, i) => {
    const o = overrides[c.id] && colorToHex(overrides[c.id]);
    colors[i] = o || defaults[i];
  });

  // Pass 3: artwork is also independent. Per-colour visits rotate the stable
  // ranking without letting a collision displace another card's artwork.
  const named = cards.map((c) => (c.art ? list.find((a) => a.name === c.art) : undefined));
  return cards.map((c, i) => {
    const color = colors[i] as string;
    const own = named[i];
    if (own) {
      return {
        color,
        defaultColor: defaults[i],
        art: own,
        recolor: colorDistance(color, own.color) > ART_MATCH_THRESHOLD,
      };
    }
    const matching = rankStable(
      list.filter((a) => colorDistance(color, a.color) <= ART_MATCH_THRESHOLD),
      c.id,
    );
    const pool = matching.length ? matching : rankStable(list, c.id);
    const variation = Math.max(0, Math.floor(c.artVariation ?? 0));
    const art = pool[variation % pool.length];
    return { color, defaultColor: defaults[i], art, recolor: matching.length === 0 };
  });
}

/** FNV-1a 32-bit hash: small, stable across runtimes. */
export function stableHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Designs ordered by hash(tournamentId + artId): stable per tournament. */
export function rankStable(
  pool: readonly CornerArtEntry[],
  tournamentId: string,
): CornerArtEntry[] {
  return [...pool].sort(
    (a, b) =>
      stableHash(`${tournamentId}:${a.id}`) - stableHash(`${tournamentId}:${b.id}`) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Theme colour a card takes when the organiser picks artwork `artId`: the
 * artwork's own colour, or null when that already is the card's default colour
 * (null clears the device-local override instead of saving a duplicate).
 */
export function artThemeColor(artId: string, defaultColor: string): string | null {
  const art = CORNER_ART.find((a) => a.id === artId);
  if (!art) return null;
  const hex = art.color.toLowerCase();
  return hex === defaultColor.toLowerCase() ? null : hex;
}
