// Phase 3 — why an event-level registration read failed.
//
// Pure, dependency-free classification so the public page can always render a
// definite state (never an endless skeleton) and so the reason is testable.
//
// The event-level RPCs ship in migration 20260836000000. Until that migration
// is applied, PostgREST answers "Could not find the function ... (PGRST202)".
// That is an operational state, not a player mistake, and it must be shown as
// such rather than surfacing a raw database message.

export type EventRegistrationFailureCode =
  "RPC_MISSING" | "CONFIG_MISSING" | "NOT_FOUND" | "UNKNOWN";

export interface EventRegistrationFailure {
  code: EventRegistrationFailureCode;
  title: string;
  description: string;
  /** True when the per-tournament Phase 2 chooser can still be attempted. */
  canFallBack: boolean;
}

const FAILURES: Readonly<Record<EventRegistrationFailureCode, EventRegistrationFailure>> = {
  RPC_MISSING: {
    code: "RPC_MISSING",
    title: "Event registration is not available yet",
    description:
      "Combined event registration has not been enabled for this site yet. Please use the individual tournament registration links, or contact the organizer.",
    canFallBack: true,
  },
  CONFIG_MISSING: {
    code: "CONFIG_MISSING",
    title: "Event registration is not available yet",
    description: "This registration service is not fully configured. Please contact the organizer.",
    canFallBack: false,
  },
  NOT_FOUND: {
    code: "NOT_FOUND",
    title: "Registration unavailable",
    description: "This event is not open for online registration.",
    canFallBack: false,
  },
  UNKNOWN: {
    code: "UNKNOWN",
    title: "Registration could not be loaded",
    description:
      "Something went wrong while loading this event's registration form. Please try again in a moment.",
    canFallBack: false,
  },
};

/** Marker written into thrown messages so the browser can classify them. */
export const EVENT_FAILURE_PREFIX = "EVENT_REGISTRATION_";

export function eventRegistrationFailure(
  code: EventRegistrationFailureCode,
): EventRegistrationFailure {
  return FAILURES[code];
}

/** Encodes a code into an Error message that survives the RPC boundary. */
export function encodeEventFailure(code: EventRegistrationFailureCode): string {
  return `${EVENT_FAILURE_PREFIX}${code}: ${FAILURES[code].description}`;
}

/** Reads a failure back out of any error (or message) reaching the browser. */
export function describeEventRegistrationFailure(error: unknown): EventRegistrationFailure {
  const message = typeof error === "string" ? error : ((error as Error | null)?.message ?? "");
  for (const code of Object.keys(FAILURES) as EventRegistrationFailureCode[]) {
    if (message.includes(`${EVENT_FAILURE_PREFIX}${code}`)) return FAILURES[code];
  }
  if (/could not find the function|PGRST202|does not exist/i.test(message)) {
    return FAILURES.RPC_MISSING;
  }
  if (/No public event registration found/i.test(message)) return FAILURES.NOT_FOUND;
  return FAILURES.UNKNOWN;
}

/** Classifies a PostgREST/Supabase RPC error server-side. */
export function classifyRpcError(error: {
  message?: string | null;
  code?: string | null;
}): EventRegistrationFailureCode {
  const code = error.code ?? "";
  const message = error.message ?? "";
  if (code === "PGRST202" || /could not find the function|does not exist/i.test(message)) {
    return "RPC_MISSING";
  }
  if (/JWT|api key|Invalid API key/i.test(message)) return "CONFIG_MISSING";
  return "UNKNOWN";
}
