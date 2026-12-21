/**
 * Centralized technical-error → human-message translation.
 *
 * Rules (see the error hierarchy in the product brief):
 *  1. A business message produced by our own services is shown as-is.
 *  2. A recognised technical error (Postgres, RLS, auth, network, Zod) is
 *     translated into a short, actionable sentence.
 *  3. Anything unrecognised falls back to a generic sentence.
 *
 * The raw error is never dropped: `logTechnicalError` keeps the full detail on
 * the console/monitoring side so developers can still diagnose failures.
 */

export const GENERIC_ERROR = "Something went wrong. Please try again.";

export const USER_ERRORS = {
  duplicate: "This already exists. Please choose a different name.",
  duplicateTournament:
    "A tournament with this name already exists. Please choose a different name.",
  duplicatePlayer: "This player already exists.",
  duplicateRegistration: "This player is already registered for this tournament.",
  foreignKey: "This item cannot be deleted because it is being used elsewhere.",
  missingRequired: "Some required information is missing. Please check the form.",
  invalidValue: "Some of the information entered isn't valid. Please review and try again.",
  permission: "You don't have permission to perform this action.",
  session: "Your session has expired. Please sign in again.",
  network: "We couldn't complete that action. Please check your connection and try again.",
  notFound: "We couldn't find that item. It may have been removed.",
  generic: GENERIC_ERROR,
} as const;

/** Internal field names must never reach the UI; these are their public labels. */
const FIELD_LABELS: Record<string, string> = {
  slug: "Tournament name",
  registration_code: "Registration code",
  tournament_id: "Tournament",
  academy_id: "Academy",
  player_id: "Player",
  user_id: "User",
  organization_id: "Organization",
  club_id: "Club",
  event_id: "Event",
  round_id: "Round",
  tiebreak_order: "Tiebreaks",
  created_at: "Created date",
  num_rounds: "Number of rounds",
  start_date: "Start date",
  end_date: "End date",
  player_fields: "Player details",
  is_public: "Visibility",
  name: "Name",
  email: "Email",
  phone: "Phone number",
  rating: "Rating",
  dob: "Date of birth",
};

export function fieldLabel(path: string): string {
  const key = path.split(".").pop() ?? path;
  return FIELD_LABELS[key] ?? key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** Markers that prove a string is developer-facing and must not be displayed. */
const TECHNICAL_MARKERS = [
  /duplicate key/i,
  /unique constraint/i,
  /foreign key/i,
  /check constraint/i,
  /not-null/i,
  /null value in column/i,
  /row-level security/i,
  /permission denied/i,
  /sqlstate/i,
  /postgres/i,
  /\bpgrst\d+/i,
  /\b2\d{4}\b/,
  /\bsql\b/i,
  /relation "/i,
  /column "/i,
  /\bJWT\b/,
  /\bundefined\b/,
  /\[object Object\]/,
  /\bat .+\(.+:\d+:\d+\)/,
  /_[a-z0-9]+_(key|fkey|pkey|check)\b/i,
  /\b[a-z]+_(id|at|code|order|fields)\b/,
  /\bzod\b/i,
  /Expected .+, received/i,
  /Failed to fetch/i,
  /fetch failed/i,
  /^HTTP \d+/i,
];

function looksTechnical(message: string): boolean {
  return TECHNICAL_MARKERS.some((re) => re.test(message));
}

interface ErrorShape {
  message?: unknown;
  code?: unknown;
  status?: unknown;
  statusCode?: unknown;
  details?: unknown;
  hint?: unknown;
  issues?: unknown;
  name?: unknown;
}

function asShape(error: unknown): ErrorShape {
  return (error && typeof error === "object" ? error : {}) as ErrorShape;
}

function rawMessage(error: unknown): string {
  if (typeof error === "string") return error;
  const shape = asShape(error);
  const parts = [shape.message, shape.details, shape.hint]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .join(" | ");
  return parts;
}

function statusOf(error: unknown): number | undefined {
  const shape = asShape(error);
  const value = shape.status ?? shape.statusCode;
  return typeof value === "number" ? value : undefined;
}

function zodIssues(error: unknown): { path: (string | number)[]; message: string }[] | null {
  const shape = asShape(error);
  if (!Array.isArray(shape.issues)) return null;
  const issues = shape.issues as { path?: (string | number)[]; message?: string }[];
  if (issues.length === 0) return null;
  return issues.map((i) => ({ path: i.path ?? [], message: i.message ?? "" }));
}

/** Turns one Zod issue into a sentence an organizer can act on. */
export function friendlyValidationMessage(path: (string | number)[], message: string): string {
  const label = path.length > 0 ? fieldLabel(String(path[path.length - 1])) : "This field";
  if (!message || looksTechnical(message) || /^invalid/i.test(message)) {
    return `${label}: please check this value.`;
  }
  const min = /at least (\d+) character/i.exec(message);
  if (min) return `${label}: please enter at least ${min[1]} characters.`;
  const max = /at most (\d+) character|less than (\d+) character/i.exec(message);
  if (max) return `${label}: please use no more than ${max[1] ?? max[2]} characters.`;
  if (/required|expected/i.test(message)) return `Please enter a ${label.toLowerCase()}.`;
  return `${label}: ${message}`;
}

function translateByCode(code: string | undefined): string | null {
  switch (code) {
    case "23505":
      return USER_ERRORS.duplicate;
    case "23503":
      return USER_ERRORS.foreignKey;
    case "23502":
      return USER_ERRORS.missingRequired;
    case "23514":
      return USER_ERRORS.invalidValue;
    case "42501":
      return USER_ERRORS.permission;
    case "PGRST301":
      return USER_ERRORS.session;
    case "PGRST116":
      return USER_ERRORS.notFound;
    default:
      return null;
  }
}

function translateByStatus(status: number | undefined): string | null {
  if (status === 401) return USER_ERRORS.session;
  if (status === 403) return USER_ERRORS.permission;
  if (status === 404) return USER_ERRORS.notFound;
  if (status === 408 || status === 429) return USER_ERRORS.network;
  if (status != null && status >= 500) return USER_ERRORS.network;
  return null;
}

function translateByText(raw: string, fallback: string): string | null {
  const text = raw.toLowerCase();
  if (/duplicate key|unique constraint|already exists/.test(text)) {
    if (/tournament/.test(text)) return USER_ERRORS.duplicateTournament;
    if (/registration/.test(text)) return USER_ERRORS.duplicateRegistration;
    if (/player/.test(text)) return USER_ERRORS.duplicatePlayer;
    return USER_ERRORS.duplicate;
  }
  if (/foreign key/.test(text)) return USER_ERRORS.foreignKey;
  if (/not-null|null value in column/.test(text)) return USER_ERRORS.missingRequired;
  if (/check constraint|invalid input syntax|invalid input value/.test(text)) {
    return USER_ERRORS.invalidValue;
  }
  if (/row-level security|permission denied|not authorized|forbidden/.test(text)) {
    return USER_ERRORS.permission;
  }
  if (/jwt|session (has )?expired|invalid token|not authenticated|unauthorized/.test(text)) {
    return USER_ERRORS.session;
  }
  if (
    /failed to fetch|fetch failed|network ?error|networkerror|load failed|timeout|timed out|econn|offline/.test(
      text,
    )
  ) {
    return USER_ERRORS.network;
  }
  if (looksTechnical(raw)) return fallback;
  return null;
}

/**
 * Converts any thrown value into a message that is safe and useful to display.
 * `fallback` is used for unrecognised or technical errors.
 */
export function toUserMessage(error: unknown, fallback: string = GENERIC_ERROR): string {
  if (error == null) return fallback;

  const issues = zodIssues(error);
  if (issues) return friendlyValidationMessage(issues[0].path, issues[0].message);

  const shape = asShape(error);
  const code = typeof shape.code === "string" ? shape.code : undefined;
  const raw = rawMessage(error).trim();

  const byText = raw ? translateByText(raw, fallback) : null;
  if (byText) return byText;

  const byCode = translateByCode(code);
  if (byCode) return byCode;

  const byStatus = translateByStatus(statusOf(error));
  if (byStatus) return byStatus;

  if (!raw) return fallback;
  // A message our own services wrote for organizers: keep it.
  return looksTechnical(raw) ? fallback : raw;
}

/** Keeps the full technical detail available to developers only. */
export function logTechnicalError(context: string, error: unknown): void {
  console.error(`[${context}]`, error);
}
