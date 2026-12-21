// Friendly message for a link name (slug) that another tournament or event
// already uses. The unique index decides; this only words the failure.

export const SLUG_TAKEN_MESSAGE = "That link name is already in use. Please choose another.";

export function isSlugConflict(error: { code?: string | null; message?: string | null }): boolean {
  return error.code === "23505" && /slug/i.test(error.message ?? "");
}
