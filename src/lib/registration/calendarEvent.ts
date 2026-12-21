// Builds a standards-compliant .ics calendar event from the registration data
// the confirmation page already shows. Pure functions plus one browser-only
// download helper — no new storage, no invented dates, no invented duration.

export interface CalendarEventInput {
  /** Event / tournament name. */
  title: string;
  /** "YYYY-MM-DD" — required; without it there is no calendar event. */
  startDate: string;
  /** "YYYY-MM-DD" of the last day, when the organizer provided one. */
  endDate?: string | null;
  /** "HH:MM" (24h), when the organizer provided one. */
  startTime?: string | null;
  /** Venue name and address, already resolved for display. */
  venueName?: string | null;
  venueAddress?: string | null;
  /** Extra context lines (registration number, organizer, status link). */
  description?: string | null;
  /** Stable identifier so re-importing updates rather than duplicates. */
  uid: string;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{1,2}):(\d{2})$/;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** ICS text escaping for TEXT values (RFC 5545 §3.3.11). */
function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Adds whole days to a "YYYY-MM-DD" value, staying in UTC calendar terms. */
function addDays(date: string, days: number): string | null {
  const match = DATE.exec(date);
  if (!match) return null;
  const [, y, m, d] = match;
  const base = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  base.setUTCDate(base.getUTCDate() + days);
  return `${base.getUTCFullYear()}-${pad(base.getUTCMonth() + 1)}-${pad(base.getUTCDate())}`;
}

function compactDate(value: string): string | null {
  const match = DATE.exec(value);
  return match ? `${match[1]}${match[2]}${match[3]}` : null;
}

function compactTime(value: string): string | null {
  const match = TIME.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${pad(hours)}${pad(minutes)}00`;
}

/** Folds long lines at 75 octets, as required by RFC 5545. */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [line.slice(0, 75)];
  let rest = line.slice(75);
  while (rest.length > 74) {
    parts.push(` ${rest.slice(0, 74)}`);
    rest = rest.slice(74);
  }
  if (rest) parts.push(` ${rest}`);
  return parts.join("\r\n");
}

export function buildCalendarLocation(input: CalendarEventInput): string | null {
  const parts = [input.venueName, input.venueAddress].map((p) => p?.trim()).filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/**
 * Returns the .ics document, or null when there is no real start date — we
 * never generate a placeholder event.
 */
export function buildCalendarEvent(
  input: CalendarEventInput,
  now: Date = new Date(),
): string | null {
  const start = compactDate(input.startDate);
  if (!start) return null;

  const time = input.startTime ? compactTime(input.startTime) : null;
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ChessManager//Registration//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeText(input.uid)}`,
    `DTSTAMP:${now
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "")}`,
  ];

  if (time) {
    // Floating local time: the venue's clock time, exactly as displayed.
    lines.push(`DTSTART:${start}T${time}`);
    const endDate = input.endDate ? compactDate(input.endDate) : null;
    if (endDate && endDate !== start) lines.push(`DTEND:${endDate}T${time}`);
  } else {
    const lastDay = input.endDate && DATE.test(input.endDate) ? input.endDate : input.startDate;
    const exclusiveEnd = addDays(lastDay, 1);
    lines.push(`DTSTART;VALUE=DATE:${start}`);
    if (exclusiveEnd) lines.push(`DTEND;VALUE=DATE:${compactDate(exclusiveEnd)}`);
  }

  lines.push(`SUMMARY:${escapeText(input.title)}`);
  const location = buildCalendarLocation(input);
  if (location) lines.push(`LOCATION:${escapeText(location)}`);
  if (input.description?.trim()) lines.push(`DESCRIPTION:${escapeText(input.description.trim())}`);
  lines.push("END:VEVENT", "END:VCALENDAR");

  return lines.map(fold).join("\r\n");
}

/** Suggests a safe file name for the downloaded event. */
export function calendarFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "event"}.ics`;
}

/** Browser-only: hands the .ics to the OS so the calendar app can import it. */
export function downloadCalendarEvent(ics: string, filename: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
