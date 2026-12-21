// Social-preview rendition of an organizer image.
//
// Share cards look best at 1200x630 (1.91:1). Organizer banners are uploaded at
// arbitrary sizes, so the *social* representation is derived on the fly with
// Supabase Storage's image transformation endpoint — the same storage the app
// already uses, no new dependency, and the artwork on the registration page is
// untouched.
//
// Non-Supabase URLs are returned unchanged (we cannot know their geometry).

export const SOCIAL_PREVIEW_WIDTH = 1200;
export const SOCIAL_PREVIEW_HEIGHT = 630;
/** JPEG/WebP quality used for the derived card; keeps files well under 1 MB. */
export const SOCIAL_PREVIEW_QUALITY = 70;

/** `cover` crops a wide banner; `contain` letterboxes a square logo. */
export type SocialFit = "cover" | "contain";

const PUBLIC_OBJECT = "/storage/v1/object/public/";
const PUBLIC_RENDER = "/storage/v1/render/image/public/";

export interface SocialPreviewResult {
  url: string;
  /** True when the URL is guaranteed to be 1200x630. */
  exact: boolean;
}

/**
 * Rewrites a public Supabase Storage object URL into a 1200x630 rendition.
 * The original object is never modified.
 */
export function toSocialPreviewUrl(url: string, fit: SocialFit = "cover"): SocialPreviewResult {
  const trimmed = url.trim();
  if (!trimmed.includes(PUBLIC_OBJECT)) return { url: trimmed, exact: false };

  const [base, query = ""] = trimmed.split("?");
  const rendered = (base ?? trimmed).replace(PUBLIC_OBJECT, PUBLIC_RENDER);
  const params = new URLSearchParams(query);
  params.set("width", String(SOCIAL_PREVIEW_WIDTH));
  params.set("height", String(SOCIAL_PREVIEW_HEIGHT));
  params.set("resize", fit);
  params.set("quality", String(SOCIAL_PREVIEW_QUALITY));
  return { url: `${rendered}?${params.toString()}`, exact: true };
}
