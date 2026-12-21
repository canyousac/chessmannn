// Pure rules for promotional ad cards on public pages. No I/O.

export const AD_SLOTS = [
  "PUBLIC_TOURNAMENT_TOP",
  "PUBLIC_TOURNAMENT_BOTTOM",
  "PUBLIC_PLAYER_TOP",
  "PUBLIC_STANDINGS_TOP",
  "PUBLIC_STANDINGS_MIDDLE",
] as const;
export type AdSlot = (typeof AD_SLOTS)[number];

export const AD_SLOT_LABELS: Record<AdSlot, string> = {
  PUBLIC_TOURNAMENT_TOP: "Tournament page (top)",
  PUBLIC_TOURNAMENT_BOTTOM: "Tournament page (bottom)",
  PUBLIC_PLAYER_TOP: "Players page (top)",
  PUBLIC_STANDINGS_TOP: "Standings page (top)",
  PUBLIC_STANDINGS_MIDDLE: "Standings page (middle)",
};

/**
 * Built-in approved destination domains (domain or any subdomain). These are
 * seeded into public.promo_ad_approved_domains; administrators manage further
 * domains there. Used only as a fallback when the live list cannot be read.
 */
export const APPROVED_AD_HOSTS = ["uber.com", "ubereats.com"] as const;

export type DestinationProblem = "invalid" | "unsafe_scheme" | "unapproved";

export const DESTINATION_MESSAGES: Record<DestinationProblem, string> = {
  invalid: "Destination is not a valid absolute web address (https://example.com/...).",
  unsafe_scheme: "Destination must start with http:// or https://.",
  unapproved:
    "This destination domain is not approved yet. An administrator must approve it first.",
};

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** Lowercased DNS domain (punycode), or null when not a public hostname. */
export function normalizeDomain(raw: string): string | null {
  let value = raw.trim().toLowerCase();
  if (!value || value.length > 253 || /[\s/@:?#]/.test(value)) return null;
  if (value.endsWith(".")) value = value.slice(0, -1);
  try {
    value = new URL(`https://${value}`).hostname;
  } catch {
    return null;
  }
  const labels = value.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  const tld = labels[labels.length - 1]!;
  if (!/^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld)) return null; // no IP literals
  return value;
}

/** Exact or dot-boundary subdomain match; never substring matching. */
export function hostMatchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Why a destination is not acceptable, or null when it is. */
export function destinationProblem(
  raw: string,
  hosts: readonly string[] = APPROVED_AD_HOSTS,
): DestinationProblem | null {
  if (raw.length > 2048 || /[\s\\]/.test(raw)) return "invalid";
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw)?.[1]?.toLowerCase();
  if (scheme && scheme !== "http" && scheme !== "https") return "unsafe_scheme";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "invalid";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "unsafe_scheme";
  if (!/^https?:\/\//i.test(raw) || url.username || url.password) return "invalid";
  const host = normalizeDomain(url.hostname);
  if (!host) return "invalid";
  const approved = hosts.map(normalizeDomain).filter((d): d is string => !!d);
  return approved.some((d) => hostMatchesDomain(host, d)) ? null : "unapproved";
}

export interface PromoAd {
  id: string;
  name: string;
  advertiser: string;
  image_url: string;
  headline: string | null;
  cta_label: string;
  destination_url: string;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  slots: string[];
}

export function isAdSlot(value: unknown): value is AdSlot {
  return typeof value === "string" && (AD_SLOTS as readonly string[]).includes(value);
}

/** Event section choosers share the existing tournament-page placements. */
export function slotsForPublicEvent(): AdSlot[] {
  return ["PUBLIC_TOURNAMENT_TOP", "PUBLIC_TOURNAMENT_BOTTOM"];
}

/** Slots shown on each public tournament tab, in priority order. */
export function slotsForPublicTab(tab: "results" | "pairings" | "players"): AdSlot[] {
  if (tab === "results") return ["PUBLIC_STANDINGS_TOP", "PUBLIC_STANDINGS_MIDDLE"];
  if (tab === "players") return ["PUBLIC_PLAYER_TOP"];
  return ["PUBLIC_TOURNAMENT_TOP", "PUBLIC_TOURNAMENT_BOTTOM"];
}

/** Only http(s) URLs on approved domains, no credentials. */
export function isApprovedDestination(
  raw: string,
  hosts: readonly string[] = APPROVED_AD_HOSTS,
): boolean {
  return destinationProblem(raw, hosts) === null;
}

/** Well-formed http(s) URL with a public hostname (no allowlist check). */
export function isSafeDestinationUrl(raw: string): boolean {
  const p = destinationProblem(raw, []);
  return p === "unapproved";
}

export function isSafeImageUrl(raw: string): boolean {
  if (raw.length > 2048 || /[\s\\]/.test(raw)) return false;
  try {
    return new URL(raw).protocol === "https:";
  } catch {
    return false;
  }
}

export function isAdEligible(
  ad: PromoAd,
  slot: AdSlot,
  now: Date,
  hosts: readonly string[] = APPROVED_AD_HOSTS,
): boolean {
  if (!ad.is_active || !ad.slots.includes(slot)) return false;
  if (ad.starts_at && new Date(ad.starts_at).getTime() > now.getTime()) return false;
  if (ad.ends_at && new Date(ad.ends_at).getTime() <= now.getTime()) return false;
  return isApprovedDestination(ad.destination_url, hosts) && isSafeImageUrl(ad.image_url);
}

/** All eligible ads, ordered by slot priority, without duplicates. */
export function pickAdsForSlots(
  ads: PromoAd[],
  slots: AdSlot[],
  now: Date,
  hosts: readonly string[] = APPROVED_AD_HOSTS,
): PromoAd[] {
  const out: PromoAd[] = [];
  for (const slot of slots) {
    for (const ad of ads) {
      if (!out.some((a) => a.id === ad.id) && isAdEligible(ad, slot, now, hosts)) out.push(ad);
    }
  }
  return out;
}

/** First eligible ad, honouring slot priority; null renders nothing. */
export function pickAdForSlots(ads: PromoAd[], slots: AdSlot[], now: Date): PromoAd | null {
  return pickAdsForSlots(ads, slots, now)[0] ?? null;
}

export type AdCorner = "right" | "left";
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Overlap with an 8px safety margin. */
export function boxesCollide(a: Box, b: Box, margin = 8): boolean {
  return (
    a.left < b.right + margin &&
    a.right > b.left - margin &&
    a.top < b.bottom + margin &&
    a.bottom > b.top - margin
  );
}

/** Preferred corner first; null only when every corner covers a control. */
export function chooseAdCorner(
  candidates: Record<AdCorner, Box>,
  obstacles: Box[],
  order: AdCorner[] = ["right", "left"],
): AdCorner | null {
  for (const corner of order) {
    if (!obstacles.some((o) => boxesCollide(candidates[corner], o))) return corner;
  }
  return null;
}

/** Why a floating card cannot be pushed live now, or null when it can. */
export function adPushBlocker(
  ad: PromoAd,
  now: Date,
  hosts: readonly string[] = APPROVED_AD_HOSTS,
): string | null {
  if (ad.ends_at && new Date(ad.ends_at).getTime() <= now.getTime())
    return "This card's end time has passed.";
  if (ad.starts_at && new Date(ad.starts_at).getTime() > now.getTime())
    return "This card has a future start time. Clear it to push now.";
  if (ad.slots.length === 0) return "Choose at least one placement first.";
  const problem = destinationProblem(ad.destination_url, hosts);
  if (problem) return DESTINATION_MESSAGES[problem];
  if (!isSafeImageUrl(ad.image_url)) return "Image must be an https URL.";
  return null;
}
