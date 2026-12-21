// Validation helpers for the organizer-uploaded social preview image.
//
// Pure data: no DOM, no I/O — so both the editor and the tests can use them.

export const SOCIAL_IMAGE_TARGET_WIDTH = 1200;
export const SOCIAL_IMAGE_TARGET_HEIGHT = 630;
export const SOCIAL_IMAGE_TARGET_RATIO = SOCIAL_IMAGE_TARGET_WIDTH / SOCIAL_IMAGE_TARGET_HEIGHT;
/** Soft character target for the social description (100–125 sweet spot). */
export const SOCIAL_DESCRIPTION_TARGET = 125;
/** Upload ceiling, matching the existing banner uploader. */
export const SOCIAL_IMAGE_MAX_BYTES = 3 * 1024 * 1024;

export const ACCEPTED_SOCIAL_IMAGE_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/webp"];

export function isAcceptedSocialImageType(type: string | undefined | null): boolean {
  return !!type && ACCEPTED_SOCIAL_IMAGE_TYPES.includes(type.toLowerCase());
}

/**
 * Describes how far an uploaded image is from the recommended 1.91:1 card.
 * Never blocks an upload — it only powers a soft warning.
 */
export function describeAspectRatio(
  width: number,
  height: number,
): { ratio: number; recommended: boolean; label: string } {
  const ratio = height > 0 ? width / height : 0;
  const recommended = Math.abs(ratio - SOCIAL_IMAGE_TARGET_RATIO) <= 0.25;
  return { ratio, recommended, label: `${width} × ${height}` };
}
