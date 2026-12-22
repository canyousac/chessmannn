/**
 * Public landing-page section deep links.
 *
 * `/` redirects to `/tournaments`, so section links carry `section` in the
 * query string. The root route lets those explicit deep links render the
 * landing page, while ordinary visits still redirect to discovery.
 */
export const LANDING_SECTIONS = ["features", "how"] as const;

export type LandingSection = (typeof LANDING_SECTIONS)[number];

export function isLandingSection(value: unknown): value is LandingSection {
  return typeof value === "string" && (LANDING_SECTIONS as readonly string[]).includes(value);
}

export function landingSectionHref(section: LandingSection) {
  return `/?section=${section}#${section}`;
}
