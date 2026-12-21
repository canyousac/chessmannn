/** Calendar-date helpers for the combined date-range field (no timestamps). */
export type IsoDate = string; // YYYY-MM-DD

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
export const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function toIso(year: number, month: number, day: number): IsoDate {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

export function todayIso(): IsoDate {
  const now = new Date();
  return toIso(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Past dates stay blocked for new ranges, but an already-stored historical
 * start date remains selectable so existing records are never invalidated.
 */
export function minSelectableDate(existing: IsoDate | null): IsoDate {
  const today = todayIso();
  return existing && existing < today ? existing : today;
}

export function formatIso(value: IsoDate | null): string {
  if (!value) return "";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return "";
  return `${SHORT_MONTHS[m - 1]} ${d}, ${y}`;
}

/** Inclusive day count between two calendar dates. */
export function rangeDuration(start: IsoDate | null, end: IsoDate | null): number | null {
  if (!start || !end) return null;
  const [ay, am, ad] = start.split("-").map(Number);
  const [by, bm, bd] = end.split("-").map(Number);
  const a = Date.UTC(ay, am - 1, ad);
  const b = Date.UTC(by, bm - 1, bd);
  return Math.floor((b - a) / 86400000) + 1;
}

export function monthOf(value: IsoDate | null): { year: number; month: number } | null {
  if (!value) return null;
  const [y, m] = value.split("-").map(Number);
  if (!y || !m) return null;
  return { year: y, month: m - 1 };
}
