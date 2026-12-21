// Pure rules for full-page sponsored campaigns. No I/O except the guarded
// browser-storage helpers at the bottom. Independent of floating promo cards.
import { isApprovedDestination, isSafeImageUrl } from "@/lib/ads/ads";

export type CampaignActivation = "draft" | "scheduled" | "pushed" | "stopped";
export type CampaignStatus = "Draft" | "Scheduled" | "Active" | "Expired" | "Inactive" | "Archived";

export interface PromoCampaign {
  id: string;
  name: string;
  image_url: string;
  headline: string;
  body: string | null;
  cta_label: string;
  destination_url: string;
  starts_at: string | null;
  ends_at: string | null;
  activation: CampaignActivation;
  pushed_at: string | null;
  stopped_at: string | null;
  archived_at: string | null;
}

/** The only fields public pages ever receive. */
export type PublicCampaign = Pick<
  PromoCampaign,
  | "id"
  | "image_url"
  | "headline"
  | "body"
  | "cta_label"
  | "destination_url"
  | "starts_at"
  | "ends_at"
  | "pushed_at"
  | "activation"
>;

const t = (iso: string | null) => (iso ? new Date(iso).getTime() : null);

const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * Full-page campaign destinations: any public https site (not limited to the
 * floating-card host allowlist). Exact https, no credentials, a real DNS
 * hostname (no IP literals, no single-label/localhost, no malformed labels).
 * Mirrors public.promo_campaign_destination_ok() in the database.
 */
export function isCampaignDestinationOk(raw: string): boolean {
  if (typeof raw !== "string" || raw.length > 2048 || /[\s\\]/.test(raw)) return false;
  if (!/^https:\/\/[^/?#@]+([/?#]|$)/i.test(raw)) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!host || host.length > 253 || host.endsWith(".")) return false;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => HOST_LABEL.test(l))) return false;
  return TLD.test(labels[labels.length - 1]!);
}

/** Floating cards keep their stricter Uber-only allowlist (re-exported for clarity). */
export const isFloatingCardDestinationOk = isApprovedDestination;

export function isExpired(c: Pick<PromoCampaign, "ends_at">, now: Date): boolean {
  const end = t(c.ends_at);
  return end !== null && end <= now.getTime();
}

/** Deliverable right now (mirrors public.live_promo_campaigns()). */
export function isCampaignLive(
  c: Pick<
    PromoCampaign,
    "activation" | "starts_at" | "ends_at" | "destination_url" | "image_url"
  > & { archived_at?: string | null },
  now: Date,
): boolean {
  if (c.archived_at) return false;
  if (isExpired(c, now)) return false;
  if (!isCampaignDestinationOk(c.destination_url) || !isSafeImageUrl(c.image_url)) return false;
  if (c.activation === "pushed") return true;
  if (c.activation === "scheduled") {
    const start = t(c.starts_at);
    return start !== null && start <= now.getTime();
  }
  return false;
}

export function campaignStatus(c: PromoCampaign, now: Date): CampaignStatus {
  if (c.archived_at) return "Archived";
  if (c.activation === "draft") return "Draft";
  if (c.activation === "stopped") return "Inactive";
  if (isExpired(c, now)) return "Expired";
  if (c.activation === "scheduled" && (t(c.starts_at) ?? Infinity) > now.getTime())
    return "Scheduled";
  return "Active";
}

export function activationSource(c: PromoCampaign): "Manual push" | "Schedule" | null {
  if (c.activation === "pushed") return "Manual push";
  if (c.activation === "scheduled") return "Schedule";
  return null;
}

/** Why a push would be refused, or null when the campaign may go live now. */
export function pushBlocker(c: PromoCampaign, now: Date): string | null {
  if (c.archived_at) return "Archived campaigns cannot be pushed.";
  if (isExpired(c, now)) return "This campaign's end time has passed.";
  if (!isCampaignDestinationOk(c.destination_url)) return "Destination must be a valid https link.";
  if (!isSafeImageUrl(c.image_url)) return "Image must be an https URL.";
  return null;
}

/**
 * Priority when several campaigns are live: the most recent manual push wins,
 * then the most recently started schedule, then id (stable tiebreak).
 */
export function orderCampaigns<T extends PublicCampaign>(list: T[]): T[] {
  const key = (c: T) => (c.activation === "pushed" ? t(c.pushed_at) : t(c.starts_at)) ?? 0;
  return [...list].sort(
    (a, b) =>
      Number(b.activation === "pushed") - Number(a.activation === "pushed") ||
      key(b) - key(a) ||
      a.id.localeCompare(b.id),
  );
}

/** The single campaign to show, never one this visitor has already seen. */
export function nextCampaign<T extends PublicCampaign>(
  list: T[],
  seen: ReadonlySet<string>,
): T | null {
  return orderCampaigns(list).find((c) => !seen.has(c.id)) ?? null;
}

// --- Once-per-visitor persistence --------------------------------------------
// A campaign id is recorded as soon as it is displayed (and again on close).
// Policy: a seen id never shows again in this browser, even if the campaign is
// stopped and pushed again later. Without storage, an in-memory set covers the
// current page session only.

export const SEEN_STORAGE_KEY = "cm.fullpage-campaigns.seen.v1";
const MAX_SEEN = 200;
const memorySeen = new Set<string>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function parseSeen(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string" && x.length <= 64)
      : [];
  } catch {
    return [];
  }
}

export function readSeen(): Set<string> {
  const out = new Set(memorySeen);
  try {
    for (const id of parseSeen(storage()?.getItem(SEEN_STORAGE_KEY) ?? null)) out.add(id);
  } catch {
    /* storage unavailable: memory only */
  }
  return out;
}

export function markSeen(id: string): void {
  memorySeen.add(id);
  try {
    const s = storage();
    if (!s) return;
    const ids = parseSeen(s.getItem(SEEN_STORAGE_KEY)).filter((x) => x !== id);
    ids.push(id);
    s.setItem(SEEN_STORAGE_KEY, JSON.stringify(ids.slice(-MAX_SEEN)));
  } catch {
    /* quota or privacy mode: memory only */
  }
}

/** Test helper. */
export function __resetMemorySeen() {
  memorySeen.clear();
}
