// Phase 5.2 — application → notification wiring helpers.
//
// Workflow modules publish lifecycle facts through these helpers. They never
// name a channel, a provider or a template. Publishing is a side-effect: every
// helper is best-effort and resolves to `null` when the notification layer
// fails, so registration, payment and approval transactions are never affected.

import { getNotificationService } from "./container";
import type { NotificationEventInput } from "./events";
import type { NotificationService, PublishResult } from "./service";
import type { NotificationRecipient } from "./types";

/** `null` means "the notification was not published"; callers ignore it. */
export type PublishOutcome = PublishResult | null;

export interface PublishOptions {
  /** Injected in tests; production uses the Phase 5.1 singleton container. */
  service?: NotificationService;
  /** Injected in tests; defaults to `console.error`. */
  onError?: (error: unknown, input: NotificationEventInput) => void;
}

function defaultOnError(error: unknown, input: NotificationEventInput): void {
  console.error("[notifications] publish failed", {
    event: input.name,
    error: error instanceof Error ? error.message : String(error),
  });
}

/**
 * The single guarded entry point. Any throw from the notification layer is
 * logged and swallowed — a notification failure must never roll back or block
 * a business workflow.
 */
export async function publishNotificationSafely(
  input: NotificationEventInput,
  options: PublishOptions = {},
): Promise<PublishOutcome> {
  const service = options.service ?? getNotificationService();
  try {
    return await service.publish(input);
  } catch (error) {
    (options.onError ?? defaultOnError)(error, input);
    return null;
  }
}

/** The registrant, addressed by the contacts the workflow already resolved. */
export function registrantRecipient(input: {
  registrationId: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
}): NotificationRecipient {
  const addresses: NotificationRecipient["addresses"] = {};
  if (input.email) addresses.email = input.email;
  if (input.phone) {
    addresses.whatsapp = input.phone;
    addresses.sms = input.phone;
  }
  const recipient: NotificationRecipient = { id: input.registrationId, kind: "player" };
  if (input.fullName) recipient.name = input.fullName;
  if (Object.keys(addresses).length > 0) recipient.addresses = addresses;
  return recipient;
}

function scopeOf(organizationId: string, tournamentId: string | null | undefined) {
  return tournamentId ? { organizationId, tournamentId } : { organizationId };
}

function compact(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
}

// ---------------------------------------------------------------------------
// registration.submitted
// ---------------------------------------------------------------------------

export interface RegistrationSubmittedEvent {
  organizationId: string;
  organizationName?: string | null;
  tournamentId?: string | null;
  tournamentName?: string | null;
  registrationId: string;
  registrationNumber?: string | null;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  /** Absolute "track my registration" link, when a public base URL is configured. */
  trackingUrl?: string | null;
  submittedAt: string;
}

export function publishRegistrationSubmitted(
  event: RegistrationSubmittedEvent,
  options: PublishOptions = {},
): Promise<PublishOutcome> {
  return publishNotificationSafely(
    {
      name: "registration.submitted",
      scope: scopeOf(event.organizationId, event.tournamentId),
      recipients: [registrantRecipient(event)],
      idempotencyKey: `registration.submitted:${event.registrationId}`,
      occurredAt: event.submittedAt,
      payload: compact({
        organization_id: event.organizationId,
        organization_name: event.organizationName ?? null,
        tournament_id: event.tournamentId ?? null,
        tournament_name: event.tournamentName ?? null,
        registration_id: event.registrationId,
        registration_number: event.registrationNumber ?? null,
        player_name: event.fullName,
        full_name: event.fullName,
        email: event.email ?? null,
        phone: event.phone ?? null,
        tracking_url: event.trackingUrl ?? null,
        submitted_at: event.submittedAt,
      }),
    },
    options,
  );
}

// ---------------------------------------------------------------------------
// payment.approved / payment.rejected
// ---------------------------------------------------------------------------

export interface PaymentDecisionEvent {
  organizationId: string;
  organizationName?: string | null;
  tournamentId?: string | null;
  tournamentName?: string | null;
  registrationId: string;
  registrationNumber?: string | null;
  paymentId: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  trackingUrl?: string | null;
}

function decisionContext(event: PaymentDecisionEvent): Record<string, unknown> {
  return {
    organization_id: event.organizationId,
    organization_name: event.organizationName ?? null,
    tournament_id: event.tournamentId ?? null,
    tournament_name: event.tournamentName ?? null,
    registration_id: event.registrationId,
    registration_number: event.registrationNumber ?? null,
    payment_id: event.paymentId,
    player_name: event.fullName ?? null,
    full_name: event.fullName ?? null,
    tracking_url: event.trackingUrl ?? null,
  };
}

/**
 * Authoritative payment amount, rendered for a WhatsApp body variable. The
 * value always comes from the payment record — never parsed back out of a
 * formatted string. The template supplies the ₹ sign itself, so only the
 * number is sent.
 */
export function formatNotificationAmount(
  amount: number | string | null | undefined,
): string | null {
  if (amount === null || amount === undefined || amount === "") return null;
  const numeric = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(numeric)) return null;
  return Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(2);
}

export interface PaymentApprovedEvent extends PaymentDecisionEvent {
  amount?: number | string | null;
  currency?: string | null;
  verifiedAt: string;
  /**
   * True when the same decision also confirmed the registration. V2 then sends
   * one `registration_confirmed_v1` message instead of an approval AND a
   * confirmation message.
   */
  registrationConfirmed?: boolean;
}

export function publishPaymentApproved(
  event: PaymentApprovedEvent,
  options: PublishOptions = {},
): Promise<PublishOutcome> {
  return publishNotificationSafely(
    {
      name: "payment.approved",
      scope: scopeOf(event.organizationId, event.tournamentId),
      recipients: [registrantRecipient(event)],
      idempotencyKey: `payment.approved:${event.paymentId}`,
      occurredAt: event.verifiedAt,
      payload: compact({
        ...decisionContext(event),
        amount: event.amount ?? null,
        payment_amount: formatNotificationAmount(event.amount),
        currency: event.currency ?? null,
        registration_confirmed: event.registrationConfirmed === true,
        verified_at: event.verifiedAt,
      }),
    },
    options,
  );
}

export interface PaymentRejectedEvent extends PaymentDecisionEvent {
  reason: string | null;
  rejectedAt: string;
  /** Authoritative payment amount from the payment record. */
  amount?: number | string | null;
  currency?: string | null;
  /**
   * "rejected" (final) or "reupload" (the organizer asked for a clearer proof).
   * Both are published as `payment.rejected` so V1 behaviour is unchanged; the
   * discriminator only selects the V2 template.
   */
  kind?: "rejected" | "reupload";
}

const DEFAULT_REJECTION_REASON = "The organizer could not verify this payment.";
const DEFAULT_REUPLOAD_REASON =
  "We could not read your payment screenshot. Please upload a clearer one.";

export function publishPaymentRejected(
  event: PaymentRejectedEvent,
  options: PublishOptions = {},
): Promise<PublishOutcome> {
  const reupload = event.kind === "reupload";
  const reason =
    event.reason?.trim() || (reupload ? DEFAULT_REUPLOAD_REASON : DEFAULT_REJECTION_REASON);
  return publishNotificationSafely(
    {
      name: "payment.rejected",
      scope: scopeOf(event.organizationId, event.tournamentId),
      recipients: [registrantRecipient(event)],
      idempotencyKey: `payment.${reupload ? "reupload_requested" : "rejected"}:${event.paymentId}:${event.rejectedAt}`,
      occurredAt: event.rejectedAt,
      payload: compact({
        ...decisionContext(event),
        // V1 body variable — unchanged, including the untrimmed organizer note.
        reason: event.reason,
        // V2 body variables.
        decision_kind: reupload ? "reupload" : "rejected",
        payment_amount: formatNotificationAmount(event.amount),
        currency: event.currency ?? null,
        rejection_reason: reupload ? null : reason,
        reupload_reason: reupload ? reason : null,
        rejected_at: event.rejectedAt,
      }),
    },
    options,
  );
}

/**
 * "Request re-upload": the payment could not be verified but the registrant may
 * try again. Same notification event as a rejection (V1 parity), its own V2
 * template, and a link that opens the registration payment step.
 */
export function publishPaymentReuploadRequested(
  event: Omit<PaymentRejectedEvent, "kind">,
  options: PublishOptions = {},
): Promise<PublishOutcome> {
  return publishPaymentRejected({ ...event, kind: "reupload" }, options);
}

// ---------------------------------------------------------------------------
// registration.confirmed
// ---------------------------------------------------------------------------

export interface RegistrationConfirmedEvent {
  organizationId: string;
  organizationName?: string | null;
  tournamentId?: string | null;
  tournamentName?: string | null;
  registrationId: string;
  registrationNumber: string | null;
  confirmedAt: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  trackingUrl?: string | null;
  /** V2 template body values ({{4}} date, {{5}} time, {{6}} venue). */
  eventDate?: string | null;
  eventTime?: string | null;
  venue?: string | null;
  /** Event → Branding → Social preview image; the WhatsApp IMAGE header media. */
  socialPreviewImageUrl?: string | null;
  /**
   * Who reached the confirmed state. "organizer" means a staff member just
   * approved it themselves, so organizers get no in-app echo of their own
   * action; the participant's email/WhatsApp confirmation is unchanged.
   */
  confirmedBy?: "organizer" | "system";
}

/**
 * Published from every path that reaches the confirmed state: the explicit
 * organizer confirmation and the payment-approval path that confirms in the
 * same transaction. The idempotency key keys on the registration, so a single
 * confirmation is published exactly once even when both paths run.
 */
export function publishRegistrationConfirmed(
  event: RegistrationConfirmedEvent,
  options: PublishOptions = {},
): Promise<PublishOutcome> {
  return publishNotificationSafely(
    {
      name: "registration.confirmed",
      scope: scopeOf(event.organizationId, event.tournamentId),
      recipients: [registrantRecipient(event)],
      idempotencyKey: `registration.confirmed:${event.registrationId}`,
      occurredAt: event.confirmedAt,
      payload: compact({
        organization_id: event.organizationId,
        organization_name: event.organizationName ?? null,
        tournament_id: event.tournamentId ?? null,
        tournament_name: event.tournamentName ?? null,
        registration_id: event.registrationId,
        registration_number: event.registrationNumber,
        player_name: event.fullName ?? null,
        full_name: event.fullName ?? null,
        tracking_url: event.trackingUrl ?? null,
        event_date: event.eventDate ?? null,
        event_time: event.eventTime ?? null,
        venue: event.venue ?? null,
        event_social_image_url: event.socialPreviewImageUrl ?? null,
        confirmed_at: event.confirmedAt,
        confirmed_by: event.confirmedBy ?? null,
      }),
    },
    options,
  );
}
