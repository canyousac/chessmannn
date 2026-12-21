// Social sharing metadata for the public event registration page.
//
// Pure data: no I/O, no framework. The server function feeds it public event
// values; the route turns the result into head() meta tags.

import { PRODUCT_NAME } from "@/lib/brand";
import { toShareImageUrl } from "@/lib/events/share-image";
import { toSocialPreviewUrl } from "@/lib/events/social-preview";
import { eventRegistrationPath } from "@/lib/registration/public-link";

/** ChessManager-branded 1200x630 card used when an event has no imagery. */
export const DEFAULT_SOCIAL_IMAGE = "/defaults/social-card.png";

export const SOCIAL_IMAGE_WIDTH = 1200;
export const SOCIAL_IMAGE_HEIGHT = 630;

export interface EventSocialInput {
  slug: string;
  /** Event name; falls back to the slug when absent. */
  name?: string | null;
  description?: string | null;
  venue?: string | null;
  city?: string | null;
  country?: string | null;
  /** Organizer-configured event banner (desktop variant). */
  bannerUrl?: string | null;
  /**
   * Organizer-uploaded Open Graph image. Authoritative when present and used
   * exactly as uploaded — never cropped, resized or regenerated.
   */
  socialImageUrl?: string | null;
  /** Overrides og:title / twitter:title only; never the event name. */
  socialTitle?: string | null;
  /** Overrides description / og:description / twitter:description verbatim. */
  socialDescription?: string | null;
  /** Organization logo, used when the event has no banner. */
  organizationLogoUrl?: string | null;
  organizationName?: string | null;
  /** ISO dates used to enrich the description when present. */
  startDate?: string | null;
  endDate?: string | null;
  /** False suppresses the registration call to action. Defaults to true. */
  registrationOpen?: boolean;
  /** Absolute origin of the current request, e.g. `https://academy.example.com`. */
  origin?: string | null;
  /** Public page path; defaults to the event registration path for `slug`. */
  path?: string | null;
}

export interface EventSocialMeta {
  title: string;
  description: string;
  url: string;
  image: string;
  imageAlt: string;
  siteName: string;
  imageWidth: number | null;
  imageHeight: number | null;
}

/** Collapses whitespace and strips markup so a description is head-safe. */
export function toPlainText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clamp(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

function isUsableImage(value: string | null | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed === "") return false;
  // Never let a crawler fall back to an icon-sized or platform asset.
  if (/favicon|lovable/i.test(trimmed)) return false;
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith("/");
}

/** Makes a relative asset path absolute when the request origin is known. */
export function absolutize(url: string, origin: string | null | undefined): string {
  if (/^https?:\/\//i.test(url)) return url;
  const base = (origin ?? "").replace(/\/+$/, "");
  return base ? `${base}${url}` : url;
}

/**
 * Resolves the share image with the documented chain:
 * organizer social preview image → event banner → organization logo →
 * ChessManager branded card.
 */
export function resolveSocialImage(input: EventSocialInput): {
  url: string;
  source: "custom" | "event" | "organization" | "fallback";
} {
  if (isUsableImage(input.socialImageUrl)) {
    return { url: input.socialImageUrl.trim(), source: "custom" };
  }
  if (isUsableImage(input.bannerUrl)) return { url: input.bannerUrl.trim(), source: "event" };
  if (isUsableImage(input.organizationLogoUrl)) {
    return { url: input.organizationLogoUrl.trim(), source: "organization" };
  }
  return { url: DEFAULT_SOCIAL_IMAGE, source: "fallback" };
}

/** Human date range, e.g. "12 Apr 2026" or "12–14 Apr 2026". */
export function formatEventDates(start?: string | null, end?: string | null): string {
  const fmt = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  };
  const from = start ? fmt(start) : "";
  const to = end ? fmt(end) : "";
  if (from && to && from !== to) return `${from} – ${to}`;
  return from || to;
}

const DESCRIPTION_MIN = 100;
const DESCRIPTION_MAX = 125;

/** Trims to a word boundary so descriptions never end mid-word. */
function clampWords(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * Dynamic, event-specific description in the 100–125 character sweet spot.
 * Only facts that exist are used; nothing is invented, and the registration
 * call to action appears only while the event actually accepts entries.
 *
 * An explicit organizer social description always wins, verbatim.
 */
export function buildEventDescription(input: EventSocialInput): string {
  const explicit = toPlainText(input.socialDescription);
  if (explicit) return explicit;

  const name = toPlainText(input.name) || input.slug;
  const organization = toPlainText(input.organizationName);
  const location = [input.venue, input.city, input.country]
    .map((part) => toPlainText(part))
    .filter(Boolean)
    .join(", ");
  const dates = formatEventDates(input.startDate, input.endDate);
  const own = toPlainText(input.description);
  const open = input.registrationOpen !== false;

  // A rich organizer description already does the job.
  if (own.length >= DESCRIPTION_MIN) return clampWords(own, 300);

  const lead = [
    open ? `Register online for ${name}` : `${name}`,
    organization ? ` by ${organization}` : "",
    dates ? `, ${dates}` : "",
    location ? `, ${location}` : "",
    ".",
  ].join("");

  const tail = open
    ? "View tournament sections and complete your entry online."
    : "View tournament sections and event details.";

  let description = own ? `${lead} ${own}` : lead;
  if (description.length < DESCRIPTION_MIN) description = `${description} ${tail}`;
  return clampWords(description.replace(/\s+/g, " ").trim(), DESCRIPTION_MAX);
}

/** Builds every value the public event page needs for its share preview. */
export function buildEventSocialMeta(input: EventSocialInput): EventSocialMeta {
  const name = toPlainText(input.name) || input.slug;
  const title = toPlainText(input.socialTitle) || name;
  const description = buildEventDescription(input);

  const image = resolveSocialImage(input);
  const isFallback = image.source === "fallback";
  const isCustom = image.source === "custom";
  // The organizer's social image is authoritative: served exactly as uploaded.
  const preview = isFallback
    ? { url: image.url, exact: true }
    : isCustom
      ? { url: image.url, exact: false }
      : toSocialPreviewUrl(image.url, image.source === "organization" ? "contain" : "cover");
  // Crawlers get a compact JPEG of the same picture (WhatsApp drops large images).
  const absoluteImage = isFallback
    ? absolutize(preview.url, input.origin)
    : toShareImageUrl(absolutize(preview.url, input.origin), input.origin);

  return {
    title: clamp(title, 120),
    description,
    url: absolutize(input.path || eventRegistrationPath(input.slug), input.origin),
    image: absoluteImage,
    imageAlt: isFallback ? `${name} — registration on ${PRODUCT_NAME}` : `${title} banner`,
    siteName: PRODUCT_NAME,
    imageWidth: preview.exact ? SOCIAL_IMAGE_WIDTH : null,
    imageHeight: preview.exact ? SOCIAL_IMAGE_HEIGHT : null,
  };
}

/** head() meta entries for a resolved share preview. */
export function eventSocialMetaTags(meta: EventSocialMeta) {
  const tags: (
    | { title: string }
    | { name: string; content: string }
    | {
        property: string;
        content: string;
      }
  )[] = [
    { title: `${meta.title} — Registration | ${meta.siteName}` },
    { name: "description", content: meta.description },
    { property: "og:title", content: meta.title },
    { property: "og:description", content: meta.description },
    { property: "og:type", content: "website" },
    { property: "og:url", content: meta.url },
    { property: "og:site_name", content: meta.siteName },
    { property: "og:image", content: meta.image },
    { property: "og:image:alt", content: meta.imageAlt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: meta.title },
    { name: "twitter:description", content: meta.description },
    { name: "twitter:image", content: meta.image },
    { name: "twitter:image:alt", content: meta.imageAlt },
  ];
  if (meta.imageWidth && meta.imageHeight) {
    tags.push(
      { property: "og:image:width", content: String(meta.imageWidth) },
      { property: "og:image:height", content: String(meta.imageHeight) },
    );
  }
  return tags;
}
