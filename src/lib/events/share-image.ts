// Crawler-safe share image URLs.
//
// WhatsApp silently drops an og:image larger than roughly 300–600 KB, and
// storage-rendered PNG banners are ~1 MB or more. Share tags therefore point at
// a same-site endpoint that serves the same picture as a compact JPEG. The
// page itself keeps showing the original upload.

export const SHARE_IMAGE_PATH = "/api/public/share-image.jpg";

/** Only public objects of our own storage are proxied. */
export function isProxyableStorageUrl(
  src: string,
  supabaseUrl: string | null | undefined,
): boolean {
  if (!supabaseUrl) return false;
  const base = supabaseUrl.replace(/\/+$/, "");
  return (
    src.startsWith(`${base}/storage/v1/object/public/`) ||
    src.startsWith(`${base}/storage/v1/render/image/public/`)
  );
}

/** Wraps a public storage image in the share endpoint when the origin is known. */
export function toShareImageUrl(src: string, origin: string | null | undefined): string {
  const base = (origin ?? "").replace(/\/+$/, "");
  if (!base || !/^https:\/\//i.test(base)) return src;
  if (!/\/storage\/v1\/(object|render\/image)\/public\//.test(src)) return src;
  return `${base}${SHARE_IMAGE_PATH}?src=${encodeURIComponent(src)}`;
}
