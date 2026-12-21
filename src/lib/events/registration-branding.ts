// Organizer branding for the public event registration page.
//
// Pure data: parsing, defaults and merge helpers only. Every value is optional
// so an event without branding renders the built-in design unchanged.

import {
  emptyEventDetails,
  parseEventDetails,
  type EventDetailsBranding,
} from "@/lib/events/event-details";

export type HeroVariant = "desktop" | "tablet" | "mobile";

/**
 * Stored shape is unchanged for backward compatibility, but organizers now
 * manage a single event banner written to `desktop`. Legacy events that only
 * filled `tablet` or `mobile` keep rendering through the fallback chain.
 */
export interface HeroImages {
  desktop: string | null;
  tablet: string | null;
  mobile: string | null;
}

export interface HeroTextBranding {
  /** Empty string means "fall back to the event value". */
  title: string;
  subtitle: string;
  description: string;
  visible: boolean;
}

export interface SocialBranding {
  /** Organizer-uploaded Open Graph image, used as-is. Null means "fall back". */
  image: string | null;
  /** Empty string means "fall back to the event value". */
  title: string;
  description: string;
  /** Preview-only call to action. Never emitted as a meta tag. */
  cta: string;
}

export interface HostBranding {
  /** Organizer-uploaded host logo. Null falls back to the organization logo / initials. */
  logo: string | null;
  /** Empty string means "fall back to the organization / contact name". */
  name: string;
  /** Empty string hides the tagline. */
  tagline: string;
  /** Optional Instagram profile URL or handle. */
  instagram: string;
  /** Optional public website URL. */
  website: string;
  /** Optional public contact phone / WhatsApp number. */
  phone: string;
  /** Optional public contact email. */
  email: string;
  /** Shows the "Verified organiser" badge on the public page. */
  verified: boolean;
}

export const emptyHostBranding: HostBranding = {
  logo: null,
  name: "",
  tagline: "",
  instagram: "",
  website: "",
  phone: "",
  email: "",
  verified: true,
};

export interface EventRegistrationBranding {
  hero: HeroImages;
  text: HeroTextBranding;
  /** tournament id → icon key from the logo collection. */
  cardIcons: Record<string, string>;
  /** Organizer-uploaded gallery image URLs. Empty means "no gallery". */
  gallery: string[];
  /** Social sharing / Open Graph overrides. */
  social: SocialBranding;
  /** Public event information that has no dedicated event column. */
  details: EventDetailsBranding;
  /** "Hosted by" card overrides. Empty values fall back to existing data. */
  host: HostBranding;
}

export const emptySocialBranding: SocialBranding = {
  image: null,
  title: "",
  description: "",
  cta: "",
};

export const emptyBranding: EventRegistrationBranding = {
  hero: { desktop: null, tablet: null, mobile: null },
  text: { title: "", subtitle: "", description: "", visible: true },
  cardIcons: {},
  gallery: [],
  social: emptySocialBranding,
  details: emptyEventDetails,
  host: emptyHostBranding,
};

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function url(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** Tolerant parse: unknown / partial documents degrade to the defaults. */
export function parseBranding(value: unknown): EventRegistrationBranding {
  if (!value || typeof value !== "object") return emptyBranding;
  const raw = value as Record<string, unknown>;
  const hero = (raw["hero"] ?? {}) as Record<string, unknown>;
  const text = (raw["text"] ?? {}) as Record<string, unknown>;
  const icons = (raw["cardIcons"] ?? {}) as Record<string, unknown>;
  const social = (raw["social"] ?? {}) as Record<string, unknown>;

  const cardIcons: Record<string, string> = {};
  for (const [key, icon] of Object.entries(icons)) {
    if (typeof icon === "string" && icon !== "") cardIcons[key] = icon;
  }

  return {
    hero: {
      desktop: url(hero["desktop"]),
      tablet: url(hero["tablet"]),
      mobile: url(hero["mobile"]),
    },
    text: {
      title: str(text["title"]),
      subtitle: str(text["subtitle"]),
      description: str(text["description"]),
      visible: text["visible"] === undefined ? true : text["visible"] !== false,
    },
    cardIcons,
    gallery: Array.isArray(raw["gallery"])
      ? (raw["gallery"] as unknown[]).filter(
          (entry): entry is string => typeof entry === "string" && entry.trim() !== "",
        )
      : [],
    social: {
      image: url(social["image"]),
      title: str(social["title"]),
      description: str(social["description"]),
      cta: str(social["cta"]),
    },
    details: parseEventDetails(raw["details"]),
    host: parseHost(raw["host"]),
  };
}

/** Host card overrides; absent documents keep the built-in fallbacks. */
function parseHost(value: unknown): HostBranding {
  if (!value || typeof value !== "object") return emptyHostBranding;
  const raw = value as Record<string, unknown>;
  return {
    logo: url(raw["logo"]),
    name: str(raw["name"]).trim(),
    tagline: str(raw["tagline"]).trim(),
    instagram: str(raw["instagram"]).trim(),
    website: str(raw["website"]).trim(),
    phone: str(raw["phone"]).trim(),
    email: str(raw["email"]).trim(),
    verified: raw["verified"] === undefined ? true : raw["verified"] !== false,
  };
}

/**
 * The single effective event banner: the new field first, then the legacy
 * per-breakpoint values, then the built-in default.
 */
export function resolveEventBanner(hero: HeroImages): string | null {
  return hero.desktop ?? hero.tablet ?? hero.mobile ?? null;
}

/** Same image at every breakpoint; responsive presentation is CSS-only. */
export function resolveHeroSources(hero: HeroImages, fallback: string) {
  const src = resolveEventBanner(hero) ?? fallback;
  return { desktop: src, tablet: src, mobile: src };
}
