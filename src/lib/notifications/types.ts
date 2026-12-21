// Phase 5.1 — shared notification domain types.
//
// Pure TypeScript: no React, no Supabase, no server functions. Every future
// notification surface (WhatsApp, Email, In-App) consumes these types rather
// than redeclaring them. Nothing here sends anything.

/**
 * A notification channel identity. None are implemented in Phase 5.1; they are
 * declared so later phases add a provider entry plus a driver, never a change
 * to the calling code.
 */
export type NotificationChannelId = "in_app" | "email" | "whatsapp" | "sms" | "push";

/** Canonical list of channel ids, in presentation order. */
export const NOTIFICATION_CHANNEL_IDS = [
  "in_app",
  "email",
  "whatsapp",
  "sms",
  "push",
] as const satisfies readonly NotificationChannelId[];

/** Type guard for untrusted channel input. */
export function isNotificationChannelId(value: unknown): value is NotificationChannelId {
  return (
    typeof value === "string" && (NOTIFICATION_CHANNEL_IDS as readonly string[]).includes(value)
  );
}

/**
 * Application event names the notification layer understands. Publishers name
 * one of these; they never name a channel.
 */
export type NotificationEventName =
  | "registration.submitted"
  | "registration.confirmed"
  | "payment.approved"
  | "payment.rejected"
  | "tournament.reminder"
  | "round.pairings_published"
  | "results.published"
  | "certificate.ready"
  | "campaign.whatsapp_message";

/** Relative urgency, used later by the router to pick channels. */
export type NotificationPriority = "low" | "normal" | "high";

/** Who a notification is addressed to, resolved by the publisher. */
export interface NotificationRecipient {
  /** Stable id of the person (auth user id, or player id for guests). */
  id: string;
  /** Kind of principal, so channel resolvers know where to look up contacts. */
  kind: "user" | "player" | "organizer";
  /** Optional display name for templating in a later phase. */
  name?: string;
  /** Optional pre-resolved addresses, keyed by channel. */
  addresses?: Partial<Record<NotificationChannelId, string>>;
}

/** Multi-tenant scope every notification carries. */
export interface NotificationScope {
  organizationId: string;
  tournamentId?: string;
}

/** Free-form, event-specific payload. Templates read from this in a later phase. */
export type NotificationPayload = Readonly<Record<string, unknown>>;

/** Raised when the notification layer is used incorrectly. */
export class NotificationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "NotificationError";
    this.code = code;
  }
}
