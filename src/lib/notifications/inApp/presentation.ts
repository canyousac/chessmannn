// Phase 5.5 — in-app presentation mapping.
//
// Turns a channel-agnostic notification event into the row the in-app inbox
// stores: title, body, priority, deep-link target and an icon key. Pure data;
// adding an event later is one entry here and nothing else.

import type { NotificationEvent } from "../events";
import type { NotificationPriority } from "../types";

/** Icon keys the UI maps to a concrete component. */
export type InAppIcon = "registration" | "payment" | "confirmed" | "rejected" | "info";

/** Tab of the Registration Center a notification deep-links into. */
export type InAppDeepLinkTab = "overview" | "inbox" | "payments";

export interface InAppNotificationContent {
  title: string;
  body: string;
  icon: InAppIcon;
  priority: NotificationPriority;
  tab: InAppDeepLinkTab;
  /** Registration reference carried into the target tab, so nobody searches. */
  ref: string | null;
}

function str(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function person(payload: Record<string, unknown>): string {
  return str(payload, "player_name") ?? str(payload, "full_name") ?? "A registrant";
}

function tournament(payload: Record<string, unknown>): string {
  return str(payload, "tournament_name") ?? "the tournament";
}

function reference(payload: Record<string, unknown>): string | null {
  return str(payload, "registration_number") ?? str(payload, "full_name");
}

/** Null means "no organizer-facing row for this occurrence". */
type Builder = (payload: Record<string, unknown>) => InAppNotificationContent | null;

/**
 * Event → in-app content. Priorities follow organizer urgency: events that
 * need an organizer action are high, outcomes are normal, the rest low.
 */
export const IN_APP_EVENT_CONTENT: Readonly<Record<string, Builder>> = Object.freeze({
  "registration.submitted": (payload) => ({
    title: "Registration submitted",
    body: `${person(payload)} submitted a registration for ${tournament(payload)}.`,
    icon: "registration",
    priority: "high",
    tab: "inbox",
    ref: reference(payload),
  }),
  // An organizer's own approval is not news to organizers; only automatic
  // confirmations (e.g. a verified gateway payment) reach the inbox.
  "registration.confirmed": (payload) =>
    str(payload, "confirmed_by") === "organizer"
      ? null
      : {
          title: "Registration confirmed",
          body: `${str(payload, "registration_number") ?? person(payload)} has been confirmed for ${tournament(payload)}.`,
          icon: "confirmed",
          priority: "normal",
          tab: "inbox",
          ref: reference(payload),
        },
  "payment.approved": (payload) => ({
    title: "Payment approved",
    body: `Payment for ${person(payload)} was approved.`,
    icon: "payment",
    priority: "normal",
    tab: "payments",
    ref: reference(payload),
  }),
  "payment.rejected": (payload) => ({
    title: "Payment re-upload requested",
    body:
      str(payload, "reason") !== null
        ? `Payment for ${person(payload)} was rejected: ${str(payload, "reason")}.`
        : `Payment for ${person(payload)} was rejected and a new proof is expected.`,
    icon: "rejected",
    priority: "high",
    tab: "payments",
    ref: reference(payload),
  }),
});

/** Content for an event, or null when the event has no in-app presentation. */
export function resolveInAppContent(event: NotificationEvent): InAppNotificationContent | null {
  const builder = IN_APP_EVENT_CONTENT[event.name];
  if (!builder) return null;
  return builder({ ...event.payload });
}

/** Type guard used by the inbox UI when reading stored rows. */
export function isInAppIcon(value: unknown): value is InAppIcon {
  return (
    value === "registration" ||
    value === "payment" ||
    value === "confirmed" ||
    value === "rejected" ||
    value === "info"
  );
}
