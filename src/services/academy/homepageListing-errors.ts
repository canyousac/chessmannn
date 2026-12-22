import { toUserMessage } from "@/lib/errors/user-error";

export type HomepageListingAudience = "academy" | "admin";

interface ErrorShape {
  code?: unknown;
  message?: unknown;
  status?: unknown;
  statusCode?: unknown;
}

function errorShape(error: unknown): ErrorShape {
  if (error && typeof error === "object") return error as ErrorShape;
  return typeof error === "string" ? { message: error } : {};
}

/** Converts listing failures into safe, actionable messages without exposing SQL details. */
export function homepageListingErrorMessage(
  error: unknown,
  fallback = "The homepage listing operation could not be completed. Please try again.",
  audience: HomepageListingAudience = "academy",
): string {
  const shape = errorShape(error);
  const code = typeof shape.code === "string" ? shape.code : "";
  const message = typeof shape.message === "string" ? shape.message : "";
  const lowerMessage = message.toLowerCase();
  const status = shape.status ?? shape.statusCode;

  if (lowerMessage === "not_authenticated" || lowerMessage === "not authenticated") {
    return "Your session could not be verified. Sign in again and retry.";
  }
  if (lowerMessage === "no_active_academy_membership") {
    return "This account does not have an active membership in the academy that owns this tournament.";
  }
  if (lowerMessage === "insufficient_academy_permission") {
    return "Your active academy role does not have permission to request homepage listing for this tournament.";
  }
  if (lowerMessage === "tournament_belongs_to_another_academy") {
    return "This tournament belongs to another academy. Switch to an academy that owns it.";
  }
  if (lowerMessage === "tournament_not_eligible") {
    return "The backend could not find this tournament with a valid organization association.";
  }
  if (lowerMessage === "event_not_found") {
    return "This event no longer exists. Refresh the page and try again.";
  }
  if (lowerMessage === "event_missing_organization") {
    return "This event has no valid organization association. An administrator needs to repair the event data before it can be listed.";
  }
  if (lowerMessage === "event_not_eligible") {
    return "This event could not be matched to its organization. Refresh the page and try again.";
  }
  if (lowerMessage === "active_submission_exists") {
    return "An active homepage listing request already exists for this item.";
  }

  if (["PGRST202", "42883"].includes(code)) {
    return "The configured Supabase project cannot find the expected homepage-listing function or signature. Verify the migration was applied to this project and refresh its API schema cache.";
  }
  if (["PGRST205", "42P01"].includes(code)) {
    return "A required homepage-listing table is missing from the configured Supabase project. Verify this deployment points to the project where the migration was applied.";
  }
  if (["PGRST204", "42703"].includes(code)) {
    return "A required database column for homepage listings is missing from the configured Supabase project. Verify its schema matches the migration.";
  }
  if (
    code === "42501" &&
    /^(forbidden|submission cannot be (?:re)?submitted|submission cannot be withdrawn)$/i.test(
      message.trim(),
    )
  ) {
    return audience === "admin"
      ? "This account does not have the required ChessManager administrator access."
      : "This account is not an active member of the academy that owns this tournament, or the request is no longer eligible for this action.";
  }
  if (
    (code === "42501" &&
      !/not authenticated|unauthorized|invalid jwt|jwt expired/.test(lowerMessage)) ||
    /permission denied|row-level security|not authorized/.test(lowerMessage)
  ) {
    return "Supabase denied this operation. Check the account role, RPC execute grants, and RLS policies; do not disable RLS.";
  }
  if (
    status === 401 ||
    code === "PGRST301" ||
    /unauthorized|not authenticated|invalid jwt|jwt expired/.test(lowerMessage)
  ) {
    return "The server could not verify your session with its configured Supabase project. Sign in again; if this persists, verify the browser and server Supabase URLs point to the same project.";
  }
  if (/supabaseurl is required|invalid supabase url|invalid url/.test(lowerMessage)) {
    return "The server Supabase URL is missing or invalid. Check the deployed SUPABASE_URL setting.";
  }
  if (
    /failed to fetch|fetch failed|network error|timeout|timed out|econn|offline/.test(lowerMessage)
  ) {
    return "Could not reach the Supabase project configured by this server. Check its URL, availability, and network connection.";
  }

  return toUserMessage(error, fallback);
}
