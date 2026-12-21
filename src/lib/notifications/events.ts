// Phase 5.1 — the notification event registry.
//
// One entry per application event, describing intent rather than behaviour.
// Adding an event later is a new entry here; no existing code changes.

import {
  NotificationError,
  type NotificationChannelId,
  type NotificationEventName,
  type NotificationPayload,
  type NotificationPriority,
  type NotificationRecipient,
  type NotificationScope,
} from "./types";

export interface NotificationEventDefinition {
  name: NotificationEventName;
  label: string;
  description: string;
  /** Channels this event is intended for once providers exist. */
  defaultChannels: readonly NotificationChannelId[];
  priority: NotificationPriority;
  /** Payload keys a template may rely on. Documented, not enforced yet. */
  payloadKeys: readonly string[];
}

function define(entry: NotificationEventDefinition): NotificationEventDefinition {
  return Object.freeze({
    ...entry,
    defaultChannels: Object.freeze([...entry.defaultChannels]),
    payloadKeys: Object.freeze([...entry.payloadKeys]),
  });
}

/** Built-in events. Registered at module load; extendable at runtime. */
export const BUILT_IN_NOTIFICATION_EVENTS: readonly NotificationEventDefinition[] = Object.freeze([
  define({
    name: "registration.submitted",
    label: "Registration submitted",
    description: "A registrant completed the public registration form.",
    // WhatsApp is the primary channel: the submission acknowledgement must
    // reach the registrant there, not only in-app/email.
    defaultChannels: ["in_app", "email", "whatsapp"],
    priority: "normal",
    payloadKeys: [
      "registration_id",
      "player_name",
      "full_name",
      "tournament_name",
      "organization_name",
      "registration_number",
      "tracking_url",
    ],
  }),
  define({
    name: "registration.confirmed",
    label: "Registration confirmed",
    description: "An organizer approved a registration and the player is enrolled.",
    defaultChannels: ["in_app", "email", "whatsapp"],
    priority: "high",
    payloadKeys: [
      "registration_id",
      "player_name",
      "full_name",
      "tournament_name",
      "organization_name",
      "registration_number",
      "tracking_url",
      "event_date",
      "event_time",
      "venue",
      "event_social_image_url",
    ],
  }),
  define({
    name: "payment.approved",
    label: "Payment approved",
    description: "An organizer accepted a payment proof.",
    defaultChannels: ["in_app", "email", "whatsapp"],
    priority: "high",
    payloadKeys: [
      "registration_id",
      "payment_id",
      "full_name",
      "tournament_name",
      "amount",
      "currency",
      "tracking_url",
    ],
  }),
  define({
    name: "payment.rejected",
    label: "Payment rejected",
    description: "An organizer rejected a payment proof and a re-upload is expected.",
    defaultChannels: ["in_app", "email", "whatsapp"],
    priority: "high",
    payloadKeys: [
      "registration_id",
      "payment_id",
      "full_name",
      "tournament_name",
      "reason",
      "tracking_url",
    ],
  }),
  define({
    name: "tournament.reminder",
    label: "Tournament reminder",
    description: "A scheduled reminder ahead of a tournament start.",
    defaultChannels: ["email", "whatsapp"],
    priority: "normal",
    payloadKeys: ["tournamentName", "startsAt", "venue"],
  }),
  define({
    name: "round.pairings_published",
    label: "Round pairings published",
    description: "Pairings for a round became visible to players.",
    defaultChannels: ["in_app", "whatsapp"],
    priority: "high",
    payloadKeys: ["roundNumber", "tournamentName", "boardNumber", "opponentName"],
  }),
  define({
    name: "results.published",
    label: "Results published",
    description: "Final results or standings were published.",
    defaultChannels: ["in_app", "email"],
    priority: "normal",
    payloadKeys: ["tournamentName", "rank", "points"],
  }),
  define({
    name: "certificate.ready",
    label: "Certificate ready",
    description: "A participation or prize certificate is available to download.",
    defaultChannels: ["in_app", "email"],
    priority: "low",
    payloadKeys: ["tournamentName", "certificateUrl"],
  }),
  define({
    name: "campaign.whatsapp_message",
    label: "WhatsApp campaign message",
    description: "An organizer sent a custom bulk WhatsApp message from the Notification Center.",
    // WhatsApp only: the recipients come from an uploaded file and are not
    // necessarily ChessManager users, so there is no in-app inbox to write to.
    defaultChannels: ["whatsapp"],
    priority: "normal",
    payloadKeys: [
      "campaign_id",
      "campaign_name",
      "custom_message",
      "campaign_banner_url",
      "phone",
      "player_name",
      "total_recipients",
    ],
  }),
]);

/**
 * A mutable registry of event definitions. Future modules register their own
 * events without touching this file.
 */
export class NotificationEventRegistry {
  private readonly entries = new Map<string, NotificationEventDefinition>();

  constructor(initial: readonly NotificationEventDefinition[] = []) {
    for (const entry of initial) this.register(entry);
  }

  register(entry: NotificationEventDefinition): this {
    if (this.entries.has(entry.name)) {
      throw new NotificationError(
        "event_already_registered",
        `Notification event "${entry.name}" is already registered.`,
      );
    }
    this.entries.set(entry.name, Object.freeze({ ...entry }));
    return this;
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  get(name: string): NotificationEventDefinition | undefined {
    return this.entries.get(name);
  }

  /** Throws when the event is unknown. Used by the service before dispatch. */
  require(name: string): NotificationEventDefinition {
    const entry = this.entries.get(name);
    if (!entry) {
      throw new NotificationError(
        "unknown_event",
        `Notification event "${name}" is not registered.`,
      );
    }
    return entry;
  }

  list(): readonly NotificationEventDefinition[] {
    return [...this.entries.values()];
  }
}

/** The registry every caller shares unless it builds its own. */
export function createDefaultEventRegistry(): NotificationEventRegistry {
  return new NotificationEventRegistry(BUILT_IN_NOTIFICATION_EVENTS);
}

/** Input a publisher hands to the service. Provider-agnostic by construction. */
export interface NotificationEventInput {
  name: NotificationEventName | (string & {});
  scope: NotificationScope;
  recipients: readonly NotificationRecipient[];
  payload?: NotificationPayload;
  /** Overrides the registry default when a caller has a reason to narrow. */
  channels?: readonly NotificationChannelId[];
  priority?: NotificationPriority;
  /** Stable key that makes re-publishing the same fact a no-op later. */
  idempotencyKey?: string;
  occurredAt?: string;
}

/** A validated, normalized event ready for the dispatcher. */
export interface NotificationEvent {
  readonly name: string;
  readonly definition: NotificationEventDefinition;
  readonly scope: NotificationScope;
  readonly recipients: readonly NotificationRecipient[];
  readonly payload: NotificationPayload;
  readonly channels: readonly NotificationChannelId[];
  readonly priority: NotificationPriority;
  readonly idempotencyKey: string | null;
  readonly occurredAt: string;
}
