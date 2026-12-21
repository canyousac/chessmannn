// Phase 7.3 — organizer payment data projection.
//
// Pure mapping only: no Supabase client, no network, no state-machine logic.
// Kept out of `paymentVerification.functions.ts` because a file declaring
// server functions must stay a thin wrapper (the split step strips siblings).
//
// The projection is strictly additive. Every manual (QR/UPI) field the
// organizer surfaces already relied on is preserved byte-for-byte; the
// gateway (Cashfree) fields are optional and null for manual payments.
// Provider/method come from the stored columns — gateway-ness is never
// inferred from status, and the existing `isGatewayPayment` helper stays the
// single classifier.

import { isGatewayPayment, type PaymentEventRow, type PaymentStatus } from "@/lib/payment";

import { toAmount } from "./payment.repo";

export const PAYMENT_ROW_COLUMNS =
  "id, registration_id, status, amount, currency, utr, screenshot_path, submitted_at, verified_at, reupload_requested_at, provider, method, provider_order_id, provider_payment_id, provider_status, attempt_count, paid_at, failure_reason";

export const PAYMENT_DETAIL_COLUMNS = `${PAYMENT_ROW_COLUMNS}, organization_id, tournament_id, notes, verification_note, internal_notes, screenshot_uploaded_at, created_at, updated_at`;

export const PAYMENT_REGISTRATION_EMBED =
  "registrations!inner(id, registration_number, full_name, phone, email, status)";

/**
 * Operational gateway columns only. Credentials (app id, secret key), webhook
 * signatures and timestamps are never selected, so they cannot be projected.
 */
export const PAYMENT_EVENT_COLUMNS =
  "id, event_type, from_status, to_status, note, created_at, provider, provider_event_id, processing_status, processed_at";

export interface RegistrationEmbed {
  id: string;
  registration_number: string | null;
  full_name: string;
  phone: string | null;
  email: string | null;
  status: string;
}

export interface RawPaymentRow {
  id: string;
  registration_id: string;
  status: PaymentStatus;
  amount: string | number;
  currency: string;
  utr: string | null;
  screenshot_path: string | null;
  submitted_at: string;
  verified_at: string | null;
  reupload_requested_at: string | null;
  provider?: string | null;
  method?: string | null;
  provider_order_id?: string | null;
  provider_payment_id?: string | null;
  provider_status?: string | null;
  attempt_count?: number | string | null;
  paid_at?: string | null;
  failure_reason?: string | null;
  registrations?: RegistrationEmbed | RegistrationEmbed[] | null;
}

export interface RawDetailRow extends RawPaymentRow {
  organization_id: string;
  tournament_id: string | null;
  notes: string | null;
  verification_note: string | null;
  internal_notes: string | null;
  screenshot_uploaded_at: string | null;
  created_at: string;
  updated_at: string;
}

export function paymentRegistrationEmbed(row: RawPaymentRow): RegistrationEmbed | null {
  const value = row.registrations;
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export interface PaymentInboxRow {
  id: string;
  registrationId: string;
  registrationNumber: string | null;
  playerName: string;
  phone: string | null;
  status: PaymentStatus;
  amount: number;
  currency: string;
  utr: string | null;
  hasScreenshot: boolean;
  submittedAt: string;
  verifiedAt: string | null;
  reuploadRequestedAt: string | null;
  // Phase 7.3 — additive, nullable for manual payments.
  provider: string | null;
  method: string | null;
  isGateway: boolean;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  providerStatus: string | null;
  attemptCount: number | null;
  paidAt: string | null;
  failureReason: string | null;
}

function toNullableInt(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? Math.trunc(numeric) : null;
}

function nullable(value: string | null | undefined): string | null {
  return value ?? null;
}

export function toInboxRow(raw: RawPaymentRow): PaymentInboxRow {
  const registration = paymentRegistrationEmbed(raw);
  const method = nullable(raw.method);
  return {
    id: raw.id,
    registrationId: raw.registration_id,
    registrationNumber: registration?.registration_number ?? null,
    playerName: registration?.full_name ?? "Unknown",
    phone: registration?.phone ?? null,
    status: raw.status,
    amount: toAmount(raw.amount),
    currency: raw.currency,
    utr: raw.utr,
    hasScreenshot: raw.screenshot_path !== null,
    submittedAt: raw.submitted_at,
    verifiedAt: raw.verified_at,
    reuploadRequestedAt: raw.reupload_requested_at,
    provider: nullable(raw.provider),
    method,
    isGateway: isGatewayPayment(method as never),
    providerOrderId: nullable(raw.provider_order_id),
    providerPaymentId: nullable(raw.provider_payment_id),
    providerStatus: nullable(raw.provider_status),
    attemptCount: toNullableInt(raw.attempt_count),
    paidAt: nullable(raw.paid_at),
    failureReason: nullable(raw.failure_reason),
  };
}

export interface PaymentReviewPayment extends PaymentInboxRow {
  /** Kept non-null for backward compatibility with existing detail consumers. */
  provider: string;
  method: string;
  payerNote: string | null;
  verificationNote: string | null;
  internalNotes: string | null;
  email: string | null;
  registrationStatus: string | null;
  screenshotUploadedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toReviewPayment(detail: RawDetailRow): PaymentReviewPayment {
  const registration = paymentRegistrationEmbed(detail);
  return {
    ...toInboxRow(detail),
    provider: detail.provider ?? "",
    method: detail.method ?? "",
    payerNote: detail.notes,
    verificationNote: detail.verification_note,
    internalNotes: detail.internal_notes,
    email: registration?.email ?? null,
    registrationStatus: registration?.status ?? null,
    screenshotUploadedAt: detail.screenshot_uploaded_at,
    createdAt: detail.created_at,
    updatedAt: detail.updated_at,
  };
}

/** Gateway audit metadata for one timeline event. Never carries payloads. */
export interface PaymentGatewayEvent {
  id: string;
  eventType: string;
  provider: string | null;
  providerEventId: string | null;
  processingStatus: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  processedAt: string | null;
  at: string;
}

export interface RawPaymentEventRow {
  id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  created_at: string;
  provider?: string | null;
  provider_event_id?: string | null;
  processing_status?: string | null;
  processed_at?: string | null;
}

/** The existing timeline shape, unchanged. */
export function toTimelineRows(
  paymentId: string,
  submittedAt: string,
  events: readonly RawPaymentEventRow[],
): PaymentEventRow[] {
  return [
    {
      id: `${paymentId}-submitted`,
      event_type: "payment_submitted",
      from_status: null,
      to_status: null,
      actor_name: null,
      note: null,
      created_at: submittedAt,
    },
    ...events.map((event) => ({
      id: event.id,
      event_type: event.event_type,
      from_status: event.from_status,
      to_status: event.to_status,
      actor_name: null,
      note: event.note,
      created_at: event.created_at,
    })),
  ];
}

export function toGatewayEvents(
  events: readonly RawPaymentEventRow[],
): readonly PaymentGatewayEvent[] {
  return Object.freeze(
    events.map((event) =>
      Object.freeze({
        id: event.id,
        eventType: event.event_type,
        provider: nullable(event.provider),
        providerEventId: nullable(event.provider_event_id),
        processingStatus: nullable(event.processing_status),
        fromStatus: event.from_status,
        toStatus: event.to_status,
        processedAt: nullable(event.processed_at),
        at: event.created_at,
      }),
    ),
  );
}
