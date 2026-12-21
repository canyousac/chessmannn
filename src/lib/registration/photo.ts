// Registration photo fields.
//
// A photo is an ordinary `file` field restricted to image extensions, so no new
// database field type is needed. The image is stored in the same private,
// image-only `payment-proofs` bucket the payment screenshots use, under a
// `<organization>/photos/<form>/` prefix that organizer read policies already
// authorize by organization membership.

import type { FieldConfig, RegistrationJson } from "./fieldTypes";

export const PHOTO_BUCKET = "payment-proofs";

/** Palette id of the Photo preset (stored as a `file` field). */
export const PHOTO_PRESET = "photo";

export const PHOTO_EXTENSIONS: readonly string[] = Object.freeze(["jpg", "jpeg", "png", "webp"]);

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export const PHOTO_CONTENT_TYPES: readonly string[] = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const EXTENSION_BY_TYPE: Readonly<Record<string, string>> = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
});

/** Default configuration of a newly added Photo field. */
export function photoFieldConfig(): FieldConfig {
  return { allowedExtensions: [...PHOTO_EXTENSIONS], maxSizeBytes: PHOTO_MAX_BYTES };
}

/** True for a file field that only accepts image extensions. */
export function isPhotoField(field: { type: string; config?: FieldConfig | null }): boolean {
  if (field.type !== "file") return false;
  const extensions = field.config?.allowedExtensions;
  if (!extensions || extensions.length === 0) return false;
  return extensions.every((ext) => PHOTO_EXTENSIONS.includes(ext.toLowerCase()));
}

export function validatePhotoFile(file: { type: string; size: number }): string | null {
  if (!PHOTO_CONTENT_TYPES.includes(file.type)) return "Upload a JPG, PNG or WebP photo";
  if (!Number.isFinite(file.size) || file.size <= 0) return "The photo appears to be empty";
  if (file.size > PHOTO_MAX_BYTES) return "The photo must be 5 MB or smaller";
  return null;
}

export function photoExtension(contentType: string): string {
  const extension = EXTENSION_BY_TYPE[contentType];
  if (!extension) throw new Error(`Unsupported photo type "${contentType}"`);
  return extension;
}

export function photoObjectPath(input: {
  organizationId: string;
  formId: string;
  contentType: string;
  id: string;
}): string {
  return `${input.organizationId}/photos/${input.formId}/${input.id}.${photoExtension(input.contentType)}`;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ANY_PHOTO_PATH = new RegExp(`^${UUID}/photos/${UUID}/${UUID}\\.(jpg|png|webp)$`, "i");

/** Any registration photo object path (used before issuing organizer read URLs). */
export function isRegistrationPhotoObjectPath(path: string): boolean {
  return ANY_PHOTO_PATH.test(path);
}

/** True when `path` is a photo issued for this specific form. */
export function isRegistrationPhotoPath(path: string, formId: string): boolean {
  if (!isRegistrationPhotoObjectPath(path)) return false;
  return path.split("/")[2]?.toLowerCase() === formId.toLowerCase();
}

function answerPath(value: RegistrationJson | undefined): string | null {
  if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const path = (value as Record<string, RegistrationJson>)["path"];
  return typeof path === "string" ? path : null;
}

/**
 * Field keys whose submitted photo was not uploaded through this form's upload
 * slot. A participant cannot point an answer at someone else's object.
 */
export function invalidPhotoAnswerKeys(
  fields: readonly { key: string; type: string; config?: FieldConfig | null }[],
  answers: Readonly<Record<string, RegistrationJson | undefined>>,
  formId: string,
): string[] {
  const invalid: string[] = [];
  for (const field of fields) {
    if (!isPhotoField(field)) continue;
    const value = answers[field.key];
    if (value === null || value === undefined) continue;
    const path = answerPath(value);
    if (path === null || !isRegistrationPhotoPath(path, formId)) invalid.push(field.key);
  }
  return invalid;
}
