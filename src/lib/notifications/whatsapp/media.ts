// Media URL validation for WhatsApp template header images.
//
// Meta's Cloud API fetches header media itself, from the public internet. This
// module decides whether a stored URL can be handed to Meta as-is. It never
// downloads, re-uploads, crops or rewrites the image: the organizer-uploaded
// artwork (Events → Branding → Social preview image, stored in the public
// `event-banners` bucket) is used exactly as it is.

export interface MediaUrlVerdict {
  /** The URL to send to Meta, or null when it cannot be used. */
  url: string | null;
  /** Machine-readable reason when `url` is null. */
  reason: "missing" | "not_absolute" | "not_public" | null;
}

/** Signed / authenticated storage URLs: Meta cannot fetch these. */
const PRIVATE_MARKERS = ["/storage/v1/object/sign/", "/storage/v1/object/authenticated/"];

/**
 * Accepts an absolute https/http URL that requires no credentials.
 * Anything else is rejected with a reason — the caller logs a diagnostic and
 * never substitutes a different image.
 */
export function resolvePublicMediaUrl(value: unknown): MediaUrlVerdict {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return { url: null, reason: "missing" };

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: null, reason: "not_absolute" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { url: null, reason: "not_absolute" };
  }
  if (PRIVATE_MARKERS.some((marker) => parsed.pathname.includes(marker))) {
    return { url: null, reason: "not_public" };
  }
  if (parsed.searchParams.has("token")) return { url: null, reason: "not_public" };

  return { url: raw, reason: null };
}
