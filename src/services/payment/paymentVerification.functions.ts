// Phase 3.5 — the organizer payment verification read/write path (ADR-0028 §6).
//
// Everything domain-shaped is delegated:
//   query clamping        → normalizeVerificationQuery
//   tab → statuses        → VERIFICATION_TAB_STATUSES
//   transitions           → organizer_decide_payment, the SQL mirror of the
//                           Phase 3.1 payment state machine
//   timeline              → buildPaymentTimeline
// Reads are paginated in the database; the full payment history is never
// loaded. Proof images are served through short-lived signed URLs from the
// private `payment-proofs` bucket.

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  PAYMENT_GATEWAY_NOT_MANUAL,
  PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE,
  buildPaymentTimeline,
  isGatewayPayment,
  isOrganizerMethodFilter,
  normalizeVerificationQuery,
  resolveOrganizerInboxScope,
  resolveOrganizerInboxView,
  type OrganizerInboxView,
  type OrganizerMethodFilter,
  type PaymentMethod,
  type PaymentStatus,
  type PaymentTimelineItem,
} from "@/lib/payment";
import {
  publishPaymentApproved,
  publishPaymentRejected,
  publishPaymentReuploadRequested,
  publishRegistrationConfirmed,
} from "@/lib/notifications/publishers";
import { resolveRegistrationNotificationContext } from "@/services/registration/notificationContext.server";

import {
  applyOrganizerInboxScope,
  loadOrganizerInboxCounts,
  type OrganizerInboxCounts,
} from "./paymentInboxScope";
import { applyPaymentInboxSearch } from "./paymentInboxSearch";
import { PAYMENT_PROOF_BUCKET } from "./payment.repo";
import {
  PAYMENT_DETAIL_COLUMNS,
  PAYMENT_EVENT_COLUMNS,
  PAYMENT_REGISTRATION_EMBED,
  PAYMENT_ROW_COLUMNS,
  toGatewayEvents,
  toInboxRow,
  toReviewPayment,
  toTimelineRows,
  type PaymentGatewayEvent,
  type PaymentInboxRow,
  type PaymentReviewPayment,
  type RawDetailRow,
  type RawPaymentEventRow,
  type RawPaymentRow,
} from "./paymentVerification.projection";
import {
  bulkDecidePaymentSchema,
  decidePaymentSchema,
  paymentIdSchema,
  paymentInboxQuerySchema,
  savePaymentReviewSchema,
} from "./paymentVerification.schema";

export type {
  PaymentGatewayEvent,
  PaymentInboxRow,
  PaymentReviewPayment,
} from "./paymentVerification.projection";

const RPC_ERRORS: Readonly<Record<string, string>> = {
  PAYMENT_NOT_FOUND: "This payment is no longer available.",
  PAYMENT_DECISION_INVALID: "That decision is not recognised.",
  PAYMENT_TRANSITION_INVALID: "That decision is not allowed for this payment.",
  PAYMENT_NOTE_REQUIRED: "A reason is required for this decision.",
  // Phase 7.2 — raised by the SQL guard for gateway (Cashfree) payments.
  [PAYMENT_GATEWAY_NOT_MANUAL]: PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE,
};

function rpcError(message: string): Error {
  for (const code of Object.keys(RPC_ERRORS)) {
    if (message.includes(code)) return new Error(RPC_ERRORS[code]!);
  }
  return new Error(message);
}

const ROW_COLUMNS = PAYMENT_ROW_COLUMNS;
const DETAIL_COLUMNS = PAYMENT_DETAIL_COLUMNS;
const REGISTRATION_EMBED = PAYMENT_REGISTRATION_EMBED;

/** Phase 7.5 — legacy keys plus the method-aware organizer buckets. */
export type PaymentInboxCounts = OrganizerInboxCounts;

export interface PaymentInboxPage {
  rows: readonly PaymentInboxRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: PaymentInboxCounts;
  /** The organizer view these rows/counts were resolved for. */
  view: OrganizerInboxView;
  methodFilter: OrganizerMethodFilter;
}

/**
 * One page of payments awaiting (or past) verification. Search, filtering,
 * sorting and pagination all run in the database — the client never receives
 * rows it did not ask for.
 *
 * Phase 7.5: the status/method scope comes from `resolveOrganizerInboxScope`,
 * the same helper the counts use, so gateway (Cashfree) payments can no longer
 * appear in a manual verification view. The legacy `tab` input still works and
 * keeps its organizer meaning.
 */
export const listPaymentInbox = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => paymentInboxQuerySchema.parse(data))
  .handler(async ({ data, context }): Promise<PaymentInboxPage> => {
    const query = normalizeVerificationQuery(data);
    const view = resolveOrganizerInboxView(data);
    const methodFilter: OrganizerMethodFilter = isOrganizerMethodFilter(data.method)
      ? data.method
      : "all";
    const scope = resolveOrganizerInboxScope(view, methodFilter);
    const counts = await loadOrganizerInboxCounts(
      context.supabase,
      data.tournament_id,
      methodFilter,
    );

    let builder = applyOrganizerInboxScope(
      context.supabase
        .from("registration_payments")
        .select(`${ROW_COLUMNS}, ${REGISTRATION_EMBED}`, { count: "exact" })
        .eq("tournament_id", data.tournament_id),
      scope,
    );

    // Search must be applied through the two-step helper: PostgREST rejects an
    // `or=` group that mixes root and embedded columns.
    builder = (
      await applyPaymentInboxSearch(context.supabase, builder, data.tournament_id, query.q)
    ).builder;
    if (query.submittedFrom !== null) builder = builder.gte("submitted_at", query.submittedFrom);
    if (query.submittedTo !== null) builder = builder.lte("submitted_at", query.submittedTo);

    const ascending = query.direction === "asc";
    const sortColumn =
      query.sort === "registration_number" ? "registrations(registration_number)" : query.sort;
    builder = builder
      .order(sortColumn, { ascending, nullsFirst: false })
      .order("submitted_at", { ascending: false })
      .range(query.offset, query.offset + query.pageSize - 1);

    const { data: rows, error, count } = await builder;
    if (error) throw new Error(error.message);

    const inboxRows = ((rows ?? []) as unknown as RawPaymentRow[]).map(toInboxRow);
    return {
      rows: inboxRows,
      total: count ?? inboxRows.length,
      page: query.page,
      pageSize: query.pageSize,
      counts,
      view,
      methodFilter,
    };
  });

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

export interface PaymentReviewDetail {
  payment: PaymentReviewPayment;
  /** Signed, short-lived URL for the private proof image. */
  proofUrl: string | null;
  timeline: readonly PaymentTimelineItem[];
  /** Phase 7.3 — additive gateway audit metadata (no payloads, no secrets). */
  gatewayEvents: readonly PaymentGatewayEvent[];
}

const PROOF_URL_TTL_SECONDS = 300;

/** Everything the review panel renders, in one round trip. */
export const getPaymentReview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => paymentIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<PaymentReviewDetail> => {
    const { data: row, error } = await context.supabase
      .from("registration_payments")
      .select(`${DETAIL_COLUMNS}, ${REGISTRATION_EMBED}`)
      .eq("id", data.payment_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error(RPC_ERRORS["PAYMENT_NOT_FOUND"]!);
    const detail = row as unknown as RawDetailRow;

    const { data: events, error: eventsError } = await context.supabase
      .from("registration_payment_events")
      .select(PAYMENT_EVENT_COLUMNS)
      .eq("payment_id", detail.id)
      .order("created_at", { ascending: true });
    if (eventsError) throw new Error(eventsError.message);
    const eventRows = (events ?? []) as unknown as RawPaymentEventRow[];

    let proofUrl: string | null = null;
    if (detail.screenshot_path) {
      const { data: signed } = await context.supabase.storage
        .from(PAYMENT_PROOF_BUCKET)
        .createSignedUrl(detail.screenshot_path, PROOF_URL_TTL_SECONDS);
      proofUrl = signed?.signedUrl ?? null;
    }

    return {
      payment: toReviewPayment(detail),
      proofUrl,
      timeline: buildPaymentTimeline(toTimelineRows(detail.id, detail.submitted_at, eventRows)),
      gatewayEvents: toGatewayEvents(eventRows),
    };
  });

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

export interface PaymentDecisionResult {
  paymentId: string;
  fromStatus: PaymentStatus;
  toStatus: PaymentStatus;
}

/**
 * Phase 5.2 — publishes the payment lifecycle facts as a side-effect of a
 * decision. It reads context only; it never re-decides, and every failure is
 * swallowed so the organizer's decision always succeeds.
 */
async function publishPaymentDecisionNotifications(
  supabase: SupabaseClient,
  paymentId: string,
  decision: string,
  note: string | null,
  payload: {
    registration_id?: string;
    registration_status?: string | null;
    registration_number?: string | null;
  },
): Promise<void> {
  // Phase 3.5 follow-up: a re-upload request is also a fact worth telling the
  // registrant. It reuses the payment_rejected template, but the link points at
  // the payment upload screen instead of the status page.
  if (decision !== "approve" && decision !== "reject" && decision !== "request_reupload") return;
  try {
    const { data, error } = await supabase
      .from("registration_payments")
      .select("id, organization_id, tournament_id, registration_id, amount, currency, verified_at")
      .eq("id", paymentId)
      .maybeSingle();
    if (error || !data) return;
    const row = data as unknown as {
      organization_id: string;
      tournament_id: string | null;
      registration_id: string;
      amount: number | string | null;
      currency: string | null;
      verified_at: string | null;
    };
    const decidedAt = row.verified_at ?? new Date().toISOString();
    const registrationId = payload.registration_id ?? row.registration_id;
    // Names, contacts and the tracking link the templates need. Read-only.
    const context = await resolveRegistrationNotificationContext(supabase, registrationId);
    const base = {
      organizationId: context?.organizationId ?? row.organization_id,
      organizationName: context?.organizationName ?? null,
      tournamentId: context?.tournamentId ?? row.tournament_id,
      tournamentName: context?.tournamentName ?? null,
      registrationId,
      registrationNumber: payload.registration_number ?? context?.registrationNumber ?? null,
      paymentId,
      fullName: context?.fullName ?? null,
      email: context?.email ?? null,
      phone: context?.phone ?? null,
      trackingUrl: context?.trackingUrl ?? null,
    };

    if (decision === "approve") {
      // A paid tournament confirms inside the same SQL transaction (ADR-0033).
      const confirmsRegistration = payload.registration_status === "approved";
      await publishPaymentApproved({
        ...base,
        amount: row.amount,
        currency: row.currency,
        verifiedAt: decidedAt,
        // V2 collapses approval + confirmation into one message; the channel
        // suppresses this approval send when the confirmation follows.
        registrationConfirmed: confirmsRegistration,
      });
      // The publisher is keyed by registration, so the explicit confirmation
      // path cannot publish this twice.
      if (confirmsRegistration) {
        await publishRegistrationConfirmed({
          ...base,
          registrationNumber: base.registrationNumber,
          confirmedAt: decidedAt,
          eventDate: context?.eventDate ?? null,
          eventTime: context?.eventTime ?? null,
          venue: context?.venue ?? null,
          socialPreviewImageUrl: context?.socialPreviewImageUrl ?? null,
          confirmedBy: "organizer",
        });
      }
      return;
    }

    if (decision === "request_reupload") {
      await publishPaymentReuploadRequested({
        ...base,
        // The button opens the registration page at the payment step.
        trackingUrl: context?.paymentUploadUrl ?? base.trackingUrl,
        reason: note,
        amount: row.amount,
        currency: row.currency,
        rejectedAt: decidedAt,
      });
      return;
    }

    await publishPaymentRejected({
      ...base,
      reason: note,
      amount: row.amount,
      currency: row.currency,
      rejectedAt: decidedAt,
    });
  } catch (cause) {
    console.error("[notifications] payment decision wiring failed", cause);
  }
}

async function decide(
  supabase: SupabaseClient,
  paymentId: string,
  decision: string,
  note: string | null,
): Promise<PaymentDecisionResult> {
  const { data, error } = await supabase.rpc("organizer_decide_payment", {
    _payment_id: paymentId,
    _decision: decision,
    _note: note,
  });
  if (error) throw rpcError(error.message);
  const payload = (data ?? {}) as {
    from_status?: PaymentStatus;
    to_status?: PaymentStatus;
    registration_id?: string;
    registration_status?: string | null;
    registration_number?: string | null;
  };

  await publishPaymentDecisionNotifications(supabase, paymentId, decision, note, payload);

  return {
    paymentId,
    fromStatus: payload.from_status ?? "pending_verification",
    toStatus: payload.to_status ?? "pending_verification",
  };
}

/**
 * The single decision entry point. Approval, rejection and re-upload requests
 * all move through the same SQL function, which mirrors the payment state
 * machine and writes the audit event in one transaction. Nothing here approves
 * a payment automatically: a human decision is always the trigger.
 */
export const decidePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => decidePaymentSchema.parse(data))
  .handler(({ data, context }) =>
    decide(context.supabase, data.payment_id, data.decision, data.note),
  );

export interface BulkPaymentDecisionResult {
  succeeded: readonly string[];
  failed: readonly { id: string; message: string }[];
}

/**
 * Reads the payment method for a bulk selection, so gateway rows can be
 * skipped before the decision RPC is ever called. Unknown ids are simply
 * absent: the RPC still raises PAYMENT_NOT_FOUND for them.
 */
async function readPaymentMethods(
  supabase: SupabaseClient,
  ids: readonly string[],
): Promise<Map<string, PaymentMethod | null>> {
  const methods = new Map<string, PaymentMethod | null>();
  const { data, error } = await supabase
    .from("registration_payments")
    .select("id, method")
    .in("id", ids as string[]);
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as { id: string; method: PaymentMethod | null }[]) {
    methods.set(row.id, row.method);
  }
  return methods;
}

/** Sequential so each transition is evaluated against fresh state. */
export const bulkDecidePayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => bulkDecidePaymentSchema.parse(data))
  .handler(async ({ data, context }): Promise<BulkPaymentDecisionResult> => {
    const succeeded: string[] = [];
    const failed: { id: string; message: string }[] = [];
    // Phase 7.2 — gateway (Cashfree) payments are verified automatically and
    // are never mutated by a bulk action. They are reported through the
    // existing `failed` channel; the SQL guard is still the boundary.
    const methods = await readPaymentMethods(context.supabase, data.payment_ids);
    for (const id of data.payment_ids) {
      if (isGatewayPayment(methods.get(id))) {
        failed.push({ id, message: PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE });
        continue;
      }
      try {
        await decide(context.supabase, id, data.decision, data.note);
        succeeded.push(id);
      } catch (error) {
        failed.push({ id, message: error instanceof Error ? error.message : "Failed" });
      }
    }
    return { succeeded, failed };
  });

export interface SaveReviewResult {
  paymentId: string;
  internalNotes: string | null;
}

/** Organizer-only notes taken while reading the proof screenshot by hand. */
export const savePaymentReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => savePaymentReviewSchema.parse(data))
  .handler(async ({ data, context }): Promise<SaveReviewResult> => {
    const { error } = await context.supabase
      .from("registration_payments")
      .update({ internal_notes: data.internal_notes })
      .eq("id", data.payment_id);
    if (error) throw new Error(error.message);
    return { paymentId: data.payment_id, internalNotes: data.internal_notes };
  });
