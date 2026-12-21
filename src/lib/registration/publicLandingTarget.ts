// Adapters that map the EXISTING public registration data onto the shape the
// public landing page renders. Pure functions: no I/O, no new queries and no
// new branding system — banner, details and text all come from the registration
// form branding that already owns them.

import {
  formatEventDateRange,
  formatStartTime,
  sanitizeWhatsappUrl,
  type EventDetailsBranding,
} from "@/lib/events/event-details";
import {
  resolveEventBanner,
  type EventRegistrationBranding,
} from "@/lib/events/registration-branding";
import type {
  PublicLandingStatus,
  PublicLandingTarget,
} from "@/components/registration/public/PublicEventLanding";

function clean(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function publicUrl(value: string | null | undefined, instagram = false): string | null {
  const input = clean(value);
  if (!input) return null;
  const candidate =
    instagram && input.startsWith("@")
      ? `https://www.instagram.com/${input.slice(1)}`
      : /^https?:\/\//i.test(input)
        ? input
        : `https://${instagram && !input.includes(".") ? `www.instagram.com/${input}` : input}`;

  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function splitLanguages(value: string): string[] {
  return value
    .split(/[,/•|]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * A map link for the venue. Organizers have no public maps URL field on the
 * public payload, so we fall back to a Maps search of the real location line.
 * Without any location the button is not rendered at all.
 */
export function venueDirectionsUrl(
  parts: readonly (string | null | undefined)[],
  mapsUrl?: string | null,
): string | null {
  const link = safeMapsUrl(mapsUrl);
  if (link) return link;
  const query = parts.filter(Boolean).join(", ").trim();
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Organizer-provided maps link, accepted only as an http(s) URL. */
export function safeMapsUrl(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Embeddable Google Maps preview for the SAME venue query the directions link
 * uses, so the preview and the button always point at one place. Keyless embed
 * endpoint: no coordinates are invented and no API configuration is required.
 */
export function venueMapEmbedUrl(parts: readonly (string | null | undefined)[]): string | null {
  const query = parts.filter(Boolean).join(", ").trim();
  if (!query) return null;
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=15&output=embed`;
}

function locationParts(
  details: EventDetailsBranding,
  event: { venue?: string | null; city?: string | null; country?: string | null },
  formVenue?: string | null,
): { venue: string | null; city: string | null } {
  const venue = clean(details.location) ?? clean(formVenue) ?? clean(event.venue);
  const city = [clean(event.city), clean(event.country)].filter(Boolean).join(", ");
  return { venue, city: city || null };
}

export interface LandingSourceCommon {
  branding: EventRegistrationBranding;
  organizerName: string;
  organizerTagline?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  priceLabel?: string | null;
  description?: string | null;
  terms?: string | null;
  status: PublicLandingStatus;
  /** Shows the verified badge on the "Hosted by" card. */
  verified?: boolean;
}

function build(
  type: "tournament" | "event",
  title: string,
  event: {
    venue?: string | null;
    city?: string | null;
    country?: string | null;
    start_date?: string | null;
    end_date?: string | null;
  },
  formVenue: string | null,
  source: LandingSourceCommon,
): PublicLandingTarget {
  const details = source.branding.details;
  const location = locationParts(details, event, formVenue);

  return {
    type,
    category: type === "event" ? "Event" : "Tournament",
    title,
    bannerUrl: resolveEventBanner(source.branding.hero),
    date: formatEventDateRange(event.start_date ?? null, event.end_date ?? null),
    startTime: formatStartTime(details.start_time),
    endTime: null,
    location,
    eventType: location.venue || location.city ? "In-person" : null,
    languages: details.languages ? splitLanguages(details.languages) : [],
    description: clean(source.description) ?? clean(details.about_long),
    terms: clean(source.terms),
    whatsappUrl: sanitizeWhatsappUrl(details.whatsapp_url),
    organizer: {
      name: clean(source.branding.host.name) ?? source.organizerName,
      avatarUrl: source.branding.host.logo,
      verified: source.verified ?? false,
      tagline: clean(source.branding.host.tagline) ?? clean(source.organizerTagline) ?? null,
      instagramUrl: publicUrl(source.branding.host.instagram, true),
      websiteUrl: publicUrl(source.branding.host.website),
    },
    registration: {
      status: source.status,
      priceLabel: clean(source.priceLabel),
      contactPhone: clean(source.contactPhone),
      contactEmail: clean(source.contactEmail),
    },
    directionsUrl: venueDirectionsUrl([location.venue, location.city], details.maps_url),
  };
}

/** Standalone tournament (and event forms opened through /register/{token}). */
export function buildTournamentLandingTarget(input: {
  view: {
    form: {
      name: string;
      description: string | null;
      venue: string | null;
      entry_fee: string | null;
      contact_name: string | null;
      contact_email: string | null;
      rules: string | null;
    };
    event: {
      name: string;
      venue: string | null;
      city: string | null;
      country: string | null;
      start_date: string | null;
      end_date: string | null;
      status: string;
      description?: string | null;
    } | null;
    tournament: { name: string; status: string } | null;
    organization: { name: string };
    availability: { state: string };
    acceptingSubmissions: boolean;
  };
  branding: EventRegistrationBranding;
}): PublicLandingTarget {
  const { view, branding } = input;
  const title = view.tournament?.name ?? view.event?.name ?? view.form.name;

  return build(
    view.tournament ? "tournament" : "event",
    title,
    {
      venue: view.event?.venue ?? null,
      city: view.event?.city ?? null,
      country: view.event?.country ?? null,
      start_date: view.event?.start_date ?? null,
      end_date: view.event?.end_date ?? null,
    },
    view.form.venue,
    {
      branding,
      organizerName: clean(view.form.contact_name) ?? view.organization.name,
      organizerTagline: null,
      contactEmail: view.form.contact_email,
      priceLabel: view.form.entry_fee,
      description: view.event?.description ?? null,
      terms: clean(branding.details.terms) ?? view.form.rules,
      status: tournamentLandingStatus(view),
      // Event forms opened through /register/{token} render the SAME hosted-by
      // card as /register/event/{slug}, so they honour the saved toggle too.
      // Tournament registrations keep their existing behaviour (no badge).
      verified: view.tournament ? false : branding.host.verified,
    },
  );
}

/** Maps the EXISTING availability/status values onto the four CTA states. */
export function tournamentLandingStatus(view: {
  availability: { state: string };
  acceptingSubmissions: boolean;
  tournament: { status: string } | null;
  event: { status: string } | null;
}): PublicLandingStatus {
  const finished = (status: string | undefined) =>
    status === "completed" || status === "finished" || status === "archived";
  if (finished(view.tournament?.status) || finished(view.event?.status)) return "completed";
  if (view.availability.state === "not_open_yet") return "draft";
  return view.acceptingSubmissions ? "open" : "closed";
}

/** Event-level registration form (/register/event/{slug}). */
export function buildEventLandingTarget(input: {
  event: {
    name: string;
    description: string | null;
    venue: string | null;
    city: string | null;
    country: string | null;
    start_date: string | null;
    end_date: string | null;
    status: string;
  };
  form: {
    description: string | null;
    venue: string | null;
    contact_name: string | null;
    contact_email: string | null;
    rules: string | null;
  } | null;
  branding: EventRegistrationBranding;
  priceLabel: string | null;
  acceptingSubmissions: boolean;
  organizationName?: string | null;
}): PublicLandingTarget {
  const { event, form, branding } = input;
  const finished =
    event.status === "completed" || event.status === "finished" || event.status === "archived";

  return build("event", event.name, event, form?.venue ?? null, {
    branding,
    organizerName: clean(form?.contact_name) ?? clean(input.organizationName) ?? "Event organizer",
    organizerTagline: null,
    contactEmail: form?.contact_email ?? null,
    priceLabel: input.priceLabel,
    description: event.description,
    terms: clean(branding.details.terms) ?? form?.rules ?? null,
    status: finished ? "completed" : input.acceptingSubmissions ? "open" : "closed",
    verified: branding.host.verified,
  });
}

/** Shared share behaviour: the native sheet when present, clipboard otherwise. */
export async function sharePublicPage(title: string): Promise<"shared" | "copied" | "failed"> {
  if (typeof window === "undefined") return "failed";
  const url = window.location.href;
  const nav = window.navigator as Navigator & {
    share?: (data: { title?: string; url?: string }) => Promise<void>;
  };
  try {
    if (typeof nav.share === "function") {
      await nav.share({ title, url });
      return "shared";
    }
    await nav.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}
