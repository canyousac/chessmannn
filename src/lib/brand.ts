/**
 * Centralized product branding. Any UI that displays the product/platform
 * brand (not organizer-created content) must read from here.
 */
export const PRODUCT_NAME = "ChessManager";

export const PRODUCT_TAGLINE = "Chess Tournament Management";

export const PRODUCT_DESCRIPTION =
  "ChessManager runs chess tournaments: pairings, standings, playoffs and results.";

/** `"Dashboard — ChessManager"` style document titles. */
export function pageTitle(section: string): string {
  return `${section} — ${PRODUCT_NAME}`;
}
