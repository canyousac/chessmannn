/**
 * FIDE TRF (Tournament Report Format) column specification.
 *
 * TRF is a fixed-column, player-centric text format: one `001` line per
 * player, followed by one 10-character block per round. All positions below
 * are 1-indexed inclusive, matching the published FIDE data-exchange spec so
 * the numbers can be checked against it directly.
 */

export type TrfSpan = readonly [start: number, end: number];

export const TRF_PLAYER_CODE = "001";

export const TRF_PLAYER_SPANS = {
  code: [1, 3],
  startNumber: [5, 8],
  sex: [10, 10],
  title: [11, 13],
  name: [15, 47],
  rating: [49, 52],
  federation: [54, 56],
  fideId: [58, 68],
  birthDate: [70, 79],
  points: [81, 84],
  rank: [86, 89],
} as const satisfies Record<string, TrfSpan>;

/** First round block starts at column 92; each block is 10 columns wide. */
export const TRF_ROUND_START = 92;
export const TRF_ROUND_WIDTH = 10;
/** Offsets inside a round block, relative to its first column (0-based). */
export const TRF_ROUND_OFFSETS = { opponent: 0, opponentWidth: 4, color: 5, result: 7 } as const;

/** Standard tournament-section data identification numbers. */
export const TRF_META_CODES = {
  name: "012",
  city: "022",
  federation: "032",
  startDate: "042",
  endDate: "052",
  playerCount: "062",
  ratedCount: "072",
  teamCount: "082",
  type: "092",
  chiefArbiter: "102",
  deputyArbiter: "112",
  timeControl: "122",
  roundDates: "132",
} as const;

/**
 * `XX*` codes are the documented extension namespace. Other software ignores
 * unrecognised codes, so Gambit uses them to round-trip data plain TRF cannot
 * express (internal ids, board numbers, tie-break values, round lifecycle).
 */
export const TRF_EXT_CODES = {
  rounds: "XXR",
  colorRank: "XXC",
  playerId: "XXP",
  board: "XXB",
  tiebreakOrder: "XXT",
  tiebreakValues: "XXV",
  meta: "XXM",
  roundState: "XXQ",
} as const;

export const TRF_KNOWN_CODES: ReadonlySet<string> = new Set<string>([
  TRF_PLAYER_CODE,
  ...Object.values(TRF_META_CODES),
  ...Object.values(TRF_EXT_CODES),
  // Team-section codes we tolerate but do not consume.
  "013",
  "023",
]);

/* ------------------------------------------------------------------ */
/* Result characters                                                    */
/* ------------------------------------------------------------------ */

export interface TrfResultSemantics {
  /** Score earned by the player whose line carries the character. */
  score: number | null;
  played: boolean;
  bye: boolean;
  /** True for forfeits and administrative decisions. */
  forfeit: boolean;
}

export const TRF_RESULTS: Record<string, TrfResultSemantics> = {
  "1": { score: 1, played: true, bye: false, forfeit: false },
  "0": { score: 0, played: true, bye: false, forfeit: false },
  "=": { score: 0.5, played: true, bye: false, forfeit: false },
  "½": { score: 0.5, played: true, bye: false, forfeit: false },
  "+": { score: 1, played: false, bye: false, forfeit: true },
  "-": { score: 0, played: false, bye: false, forfeit: true },
  W: { score: 1, played: false, bye: false, forfeit: true },
  D: { score: 0.5, played: false, bye: false, forfeit: true },
  L: { score: 0, played: false, bye: false, forfeit: true },
  H: { score: 0.5, played: false, bye: true, forfeit: false },
  F: { score: 1, played: false, bye: true, forfeit: false },
  U: { score: null, played: false, bye: true, forfeit: false },
  Z: { score: 0, played: false, bye: true, forfeit: false },
  " ": { score: null, played: false, bye: false, forfeit: false },
};

export function isKnownResultChar(char: string): boolean {
  return Object.prototype.hasOwnProperty.call(TRF_RESULTS, char);
}

/* ------------------------------------------------------------------ */
/* Fixed-width helpers                                                  */
/* ------------------------------------------------------------------ */

export function readSpan(line: string, span: TrfSpan): string {
  return line.slice(span[0] - 1, span[1]).trim();
}

export function writeSpan(
  buffer: string[],
  span: TrfSpan,
  value: string,
  align: "left" | "right" = "left",
) {
  const width = span[1] - span[0] + 1;
  const clipped = value.length > width ? value.slice(0, width) : value;
  const padded = align === "right" ? clipped.padStart(width, " ") : clipped.padEnd(width, " ");
  for (let i = 0; i < width; i++) buffer[span[0] - 1 + i] = padded[i] ?? " ";
}

export function blankLine(length: number): string[] {
  return new Array<string>(length).fill(" ");
}

export function finishLine(buffer: string[]): string {
  return buffer.join("").replace(/\s+$/, "");
}

/** TRF prints points with one decimal: `2.5`, `3.0`. */
export function formatPoints(score: number | null): string {
  if (score === null) return "";
  return score.toFixed(1);
}

export function roundSpan(roundIndex: number): {
  opponent: TrfSpan;
  color: TrfSpan;
  result: TrfSpan;
} {
  const base = TRF_ROUND_START + roundIndex * TRF_ROUND_WIDTH;
  return {
    opponent: [base, base + TRF_ROUND_OFFSETS.opponentWidth - 1] as const,
    color: [base + TRF_ROUND_OFFSETS.color, base + TRF_ROUND_OFFSETS.color] as const,
    result: [base + TRF_ROUND_OFFSETS.result, base + TRF_ROUND_OFFSETS.result] as const,
  };
}
