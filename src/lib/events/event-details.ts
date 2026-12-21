// Public event information (date, time, duration, age limit, languages,
// location) for the event registration page.
//
// Pure data + formatting. The genuinely new values (start time, duration, age
// limit, languages, extra location text, long description) live inside the
// existing `registration_branding` JSON document — the event's own columns
// (start_date, end_date, venue, city, country, description) stay the single
// source of truth for everything that already exists.

export interface EventDetailsBranding {
  /** 24h "HH:MM". Empty means "not provided". */
  start_time: string;
  /** Presentation text entered by the organizer, e.g. "3 Hours". */
  duration: string;
  age_limit: string;
  languages: string;
  /** Overrides the venue/city line when set. */
  location: string;
  location_details: string;
  /** Optional Google Maps link; the navigate button opens it when valid. */
  maps_url: string;
  /** Optional long description shown after the event description. */
  about_long: string;
  /** Organizer-authored terms shown to participants before they register. */
  terms: string;
  /** Optional public WhatsApp community/group invite link. Empty means hidden. */
  whatsapp_url: string;
}

/** Hosts WhatsApp itself uses for group, community and chat links. */
const WHATSAPP_HOSTS = [
  "chat.whatsapp.com",
  "wa.me",
  "api.whatsapp.com",
  "whatsapp.com",
  "www.whatsapp.com",
] as const;

/**
 * Returns the trimmed link when it is a valid http(s) WhatsApp URL, else null.
 * Used both by the organizer form (validation) and the public pages (render or
 * render nothing).
 */
export function sanitizeWhatsappUrl(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  return WHATSAPP_HOSTS.some((allowed) => host === allowed) ? raw : null;
}

export const emptyEventDetails: EventDetailsBranding = {
  start_time: "",
  duration: "",
  age_limit: "",
  languages: "",
  location: "",
  location_details: "",
  maps_url: "",
  about_long: "",
  terms: "",
  whatsapp_url: "",
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseEventDetails(value: unknown): EventDetailsBranding {
  if (!value || typeof value !== "object") return emptyEventDetails;
  const raw = value as Record<string, unknown>;
  return {
    start_time: text(raw["start_time"]).trim(),
    duration: text(raw["duration"]).trim(),
    age_limit: text(raw["age_limit"]).trim(),
    languages: text(raw["languages"]).trim(),
    location: text(raw["location"]).trim(),
    location_details: text(raw["location_details"]),
    maps_url: text(raw["maps_url"]).trim(),
    about_long: text(raw["about_long"]),
    terms: text(raw["terms"]),
    whatsapp_url: text(raw["whatsapp_url"]).trim(),
  };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * "2026-08-23" → "Sun 23 Aug 2026". Formatted from the calendar parts only, so
 * server and client render identically (no locale or timezone drift).
 */
export function formatEventDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
}

/** Full event date line, collapsing a single-day range. */
export function formatEventDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
): string | null {
  const from = formatEventDay(start);
  const to = formatEventDay(end);
  if (from && to && from !== to) return `${from} – ${to}`;
  return from ?? to;
}

/** "10:00" → "10:00 AM". Unparseable values are returned untouched. */
export function formatStartTime(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(raw);
  if (!match) return raw;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return raw;
  const suffix = hours < 12 ? "AM" : "PM";
  const display = hours % 12 === 0 ? 12 : hours % 12;
  return `${display}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** Human location line: organizer override first, else the event's own fields. */
export function formatEventLocationLine(
  details: EventDetailsBranding,
  event: { venue?: string | null; city?: string | null; country?: string | null },
): string | null {
  if (details.location.trim()) return details.location.trim();
  const line = [event.venue, event.city, event.country].filter(Boolean).join(", ");
  return line || null;
}
