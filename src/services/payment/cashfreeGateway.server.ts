// Cashfree Phase 2 — server-side orchestration for the Cashfree sandbox driver.
//
// Server-only by filename (`*.server.ts` is blocked from client bundles). No
// server function, no route and no component imports this module yet: Phase 2
// delivers provider capability, NOT a participant path. Cashfree stays
// `available: false` in the provider registry, so nothing here is reachable by a
// user.
//
// What this file does:
//   * reads the authoritative payment row (the money fact) with the Phase 1
//     gateway columns;
//   * cross-checks the amount against the tournament payment settings;
//   * reuses an existing Cashfree order instead of creating a duplicate;
//   * creates a Cashfree order through the existing `PaymentGatewayDriver`;
//   * records the interaction in the EXISTING `registration_payment_events`
//     table with credentials redacted;
//   * retrieves and normalizes Cashfree payment status WITHOUT deciding the
//     final payment or registration state (that is Phase 3).

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  buildGatewayIdempotencyKey,
  buildGatewayOrderId,
  gatewayOutcomeToPaymentStatus,
  type GatewayOrderRequest,
  type GatewayPaymentSnapshot,
  type PaymentStatus,
} from "@/lib/payment";
import {
  CashfreeError,
  CASHFREE_WEBHOOK_PATH,
  createCashfreeGatewayDriver,
  redactPayload,
  type CashfreeGatewayDriver,
} from "@/lib/payment/cashfree";
import { registrationStatusPath } from "@/lib/registration/public-link";
import { resolveAppBaseUrl } from "@/lib/notifications/app-base-url.server";

import {
  REGISTRATION_PAYMENT_GATEWAY_COLUMNS,
  loadTournamentPaymentSettings,
  toAmount,
} from "./payment.repo";
import type { RegistrationPaymentGatewayRow } from "./payment.types";

/** Event types written to `registration_payment_events` by this phase. */
export const CASHFREE_EVENT_ORDER_CREATED = "gateway_order_created";
export const CASHFREE_EVENT_ORDER_REUSED = "gateway_order_reused";
export const CASHFREE_EVENT_STATUS_CHECKED = "gateway_status_checked";
export const CASHFREE_EVENT_ORDER_FAILED = "gateway_order_failed";

/** Cent tolerance when comparing two decimal amounts. */
const AMOUNT_EPSILON = 0.005;

/** Returns the persisted payable total after checking its coupon arithmetic. */
export function expectedGatewayPayableAmount(payment: RegistrationPaymentGatewayRow): number {
  const payable = toAmount(payment.amount);
  const original = toAmount(payment.original_amount ?? payment.amount);
  const discount = toAmount(payment.coupon_discount ?? 0);
  const expected = Math.round((original - discount) * 100) / 100;
  if (
    !Number.isFinite(payable) ||
    payable <= 0 ||
    original <= 0 ||
    discount < 0 ||
    discount >= original ||
    Math.abs(expected - payable) > AMOUNT_EPSILON
  ) {
    throw new CashfreeError(
      "invalid_amount",
      "The payment amount does not match its saved pricing.",
    );
  }
  return payable;
}

export interface CashfreeOrderOutcome {
  paymentId: string;
  providerOrderId: string;
  /** Returned to the caller only; never persisted in a payment column (none exists). */
  paymentSessionId: string | null;
  providerStatus: string | null;
  amount: number;
  currency: string;
  returnUrl: string;
  attempt: number;
  /** True when an existing Cashfree order was reused instead of created. */
  reused: boolean;
}

interface RegistrationIdentity {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  public_token: string;
}

interface RegistrationIdentityRow extends RegistrationIdentity {
  form_id: string | null;
  answers: Record<string, unknown> | null;
}

function firstText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) {
    for (const entry of value) {
      const text = firstText(entry);
      if (text) return text;
    }
  }
  return null;
}

/**
 * Recovers contact details that the registration answered under a custom field
 * key. `registrations.email` / `registrations.phone` are only projected from the
 * reserved `email` / `phone` keys, so an organizer-built form using its own key
 * (for example `mobile`) leaves those columns null even though the participant
 * did supply the value. Fields are matched by their declared `field_type`, never
 * by a guessed key name, and nothing is invented: only answers already stored on
 * this registration are read.
 */
async function recoverContactFromAnswers(
  supabase: SupabaseClient,
  row: RegistrationIdentityRow,
): Promise<{ email: string | null; phone: string | null }> {
  const email = row.email;
  const phone = row.phone;
  if ((email && phone) || !row.form_id || !row.answers) return { email, phone };

  const { data, error } = await supabase
    .from("registration_form_fields")
    .select("field_key, field_type, position")
    .eq("form_id", row.form_id)
    .in("field_type", ["email", "phone"])
    .order("position", { ascending: true });
  if (error) return { email, phone };

  let recoveredEmail = email;
  let recoveredPhone = phone;
  for (const field of (data ?? []) as { field_key: string; field_type: string }[]) {
    const value = firstText(row.answers[field.field_key]);
    if (!value) continue;
    if (field.field_type === "email" && !recoveredEmail) recoveredEmail = value;
    if (field.field_type === "phone" && !recoveredPhone) recoveredPhone = value;
  }
  return { email: recoveredEmail, phone: recoveredPhone };
}

/**
 * Reads the payment row including the Phase 1 gateway columns. The row is the
 * authoritative source of the amount; nothing from a browser is consulted.
 */
export async function loadGatewayPayment(
  supabase: SupabaseClient,
  paymentId: string,
): Promise<RegistrationPaymentGatewayRow | null> {
  const { data, error } = await supabase
    .from("registration_payments")
    .select(REGISTRATION_PAYMENT_GATEWAY_COLUMNS)
    .eq("id", paymentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as RegistrationPaymentGatewayRow | null) ?? null;
}

export async function loadRegistrationIdentity(
  supabase: SupabaseClient,
  registrationId: string,
): Promise<RegistrationIdentity | null> {
  const { data, error } = await supabase
    .from("registrations")
    .select("id, full_name, email, phone, public_token, form_id, answers")
    .eq("id", registrationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = (data as RegistrationIdentityRow | null) ?? null;
  if (!row) return null;
  const contact = await recoverContactFromAnswers(supabase, row);
  return {
    id: row.id,
    full_name: row.full_name,
    email: contact.email,
    phone: contact.phone,
    public_token: row.public_token,
  };
}

/**
 * Server-built return URL. The participant cannot influence it: the host comes
 * from configuration and the path from the registration's own public token.
 * The return URL is NOT authoritative for payment success — Cashfree appends the
 * order id to it and Phase 3 verification decides the outcome.
 */
export function buildCashfreeReturnUrl(
  publicToken: string,
  baseUrl: string | null = resolveAppBaseUrl(),
): string {
  if (!baseUrl) {
    throw new CashfreeError(
      "invalid_return_url",
      "No public app base URL is configured, so a Cashfree return URL cannot be built.",
      { details: ["APP_BASE_URL is not set"] },
    );
  }
  return `${baseUrl.replace(/\/+$/, "")}${registrationStatusPath(publicToken)}?payment=cashfree`;
}

/**
 * Server-built notify URL — the webhook route Cashfree must call. Returns null
 * when no public base URL is configured (a local run), in which case the order
 * is created without `notify_url` and the dashboard-configured webhook URL
 * remains the delivery target. Only https is sent to the provider.
 */
export function buildCashfreeNotifyUrl(
  baseUrl: string | null = resolveAppBaseUrl(),
): string | null {
  if (!baseUrl) return null;
  const url = `${baseUrl.replace(/\/+$/, "")}${CASHFREE_WEBHOOK_PATH}`;
  return /^https:\/\//i.test(url) ? url : null;
}

/**
 * Verifies the amount that will be sent to Cashfree against the server-side
 * tournament payment settings. Throws `invalid_amount` rather than creating an
 * order the organizer never configured.
 */
export async function assertServerDerivedAmount(
  supabase: SupabaseClient,
  payment: RegistrationPaymentGatewayRow,
): Promise<number> {
  const amount = expectedGatewayPayableAmount(payment);
  const originalAmount = toAmount(payment.original_amount ?? payment.amount);
  if (!payment.tournament_id) return amount;

  const settings = await loadTournamentPaymentSettings(supabase, payment.tournament_id);
  if (!settings) return amount;

  const expected = toAmount(settings.entry_fee);
  if (Math.abs(expected - originalAmount) > AMOUNT_EPSILON) {
    throw new CashfreeError(
      "invalid_amount",
      "The payment amount does not match the tournament entry fee.",
      { details: [`entry ${originalAmount.toFixed(2)}`, `settings ${expected.toFixed(2)}`] },
    );
  }
  if ((settings.currency ?? "").toUpperCase() !== (payment.currency ?? "").toUpperCase()) {
    throw new CashfreeError(
      "invalid_amount",
      "The payment currency does not match the tournament settings.",
    );
  }
  return amount;
}

async function recordEvent(
  supabase: SupabaseClient,
  payment: RegistrationPaymentGatewayRow,
  eventType: string,
  payload: unknown,
  note: string | null = null,
): Promise<void> {
  const { error } = await supabase.from("registration_payment_events").insert({
    payment_id: payment.id,
    registration_id: payment.registration_id,
    organization_id: payment.organization_id,
    event_type: eventType,
    provider: "cashfree",
    processing_status: "processed",
    processed_at: new Date().toISOString(),
    note,
    // Redacted: no credential, header or token can enter the audit trail.
    payload: redactPayload(payload) as Record<string, unknown>,
  });
  // An audit-write failure must not be mistaken for a payment failure.
  if (error) console.error("[cashfree] payment event write failed", error.message);
}

/**
 * Creates — or reuses — the Cashfree order for one payment.
 *
 * IDEMPOTENCY: a payment that already carries `provider_order_id` is never sent
 * to Cashfree again; the existing order is returned. The Phase 1 unique indexes
 * on `(provider, provider_order_id)` and `provider_idempotency_key` are the
 * database-level backstop, and the order id itself is deterministic
 * (`buildGatewayOrderId(paymentId, attempt)`), so a retried call cannot produce a
 * second provider order.
 *
 * RETRY: none. A transient failure is reported to the caller; no automatic
 * re-issue of an order is attempted in this phase.
 */
export async function ensureCashfreeOrder(
  supabase: SupabaseClient,
  paymentId: string,
  driver: CashfreeGatewayDriver = createCashfreeGatewayDriver(),
): Promise<CashfreeOrderOutcome> {
  const payment = await loadGatewayPayment(supabase, paymentId);
  if (!payment) throw new CashfreeError("invalid_order", "The payment record does not exist.");
  if (payment.provider !== "cashfree") {
    throw new CashfreeError(
      "invalid_order",
      "This payment is not a Cashfree payment; the manual flow remains in charge of it.",
    );
  }

  const amount = await assertServerDerivedAmount(supabase, payment);
  const currency = (payment.currency ?? "INR").toUpperCase();

  if (payment.provider_order_id) {
    const registrationToken = (await loadRegistrationIdentity(supabase, payment.registration_id))
      ?.public_token;
    const outcome: CashfreeOrderOutcome = {
      paymentId: payment.id,
      providerOrderId: payment.provider_order_id,
      paymentSessionId: null,
      providerStatus: payment.provider_status ?? null,
      amount,
      currency,
      returnUrl: registrationToken ? buildCashfreeReturnUrl(registrationToken) : "",
      attempt: payment.attempt_count ?? 1,
      reused: true,
    };
    await recordEvent(supabase, payment, CASHFREE_EVENT_ORDER_REUSED, {
      provider_order_id: payment.provider_order_id,
      provider_status: payment.provider_status ?? null,
    });
    return outcome;
  }

  const registration = await loadRegistrationIdentity(supabase, payment.registration_id);
  if (!registration) {
    throw new CashfreeError(
      "invalid_customer",
      "The registration behind this payment no longer exists.",
    );
  }

  const attempt = payment.attempt_count ?? 1;
  const request: GatewayOrderRequest = {
    paymentId: payment.id,
    registrationId: payment.registration_id,
    organizationId: payment.organization_id,
    tournamentId: payment.tournament_id,
    orderId: buildGatewayOrderId(payment.id, attempt),
    amount,
    currency,
    idempotencyKey: buildGatewayIdempotencyKey(payment.id, attempt),
    returnUrl: buildCashfreeReturnUrl(registration.public_token),
    notifyUrl: buildCashfreeNotifyUrl(),
    attempt,
  };

  let result;
  try {
    result = await driver.createOrderFor(request, {
      customer: {
        // Non-PII, stable reference. Never a database sequence.
        customerId: `reg_${payment.registration_id.replace(/-/g, "")}`.slice(0, 50),
        name: registration.full_name,
        email: registration.email,
        phone: registration.phone,
      },
      note: null,
    });
  } catch (error) {
    const safe =
      error instanceof CashfreeError
        ? error.toSafeJSON()
        : { code: "provider_error", message: "Cashfree order creation failed.", status: null };
    await recordEvent(supabase, payment, CASHFREE_EVENT_ORDER_FAILED, {
      order_id: request.orderId,
      error: safe,
    });
    throw error;
  }

  const { error } = await supabase
    .from("registration_payments")
    .update({
      provider_order_id: result.providerOrderId,
      provider_status: result.providerStatus,
      provider_idempotency_key: request.idempotencyKey,
      attempt_count: attempt,
    })
    .eq("id", payment.id)
    // Only claim the row while it has no order: a concurrent creation loses.
    .is("provider_order_id", null);
  if (error)
    throw new CashfreeError("duplicate_order", "The payment already has a Cashfree order.");

  await recordEvent(supabase, payment, CASHFREE_EVENT_ORDER_CREATED, {
    order_id: request.orderId,
    provider_order_id: result.providerOrderId,
    provider_status: result.providerStatus,
    amount,
    currency,
    environment: driver.environment,
    // The session id is a short-lived checkout handle, not a credential; it is
    // recorded so support can correlate a checkout attempt.
    payment_session_id_present: Boolean(result.paymentSessionId),
  });

  return {
    paymentId: payment.id,
    providerOrderId: result.providerOrderId,
    paymentSessionId: result.paymentSessionId,
    providerStatus: result.providerStatus,
    amount,
    currency,
    returnUrl: request.returnUrl,
    attempt,
    reused: false,
  };
}

export interface CashfreeStatusOutcome {
  snapshot: GatewayPaymentSnapshot;
  /** The existing engine's mapping. Informational in Phase 2. */
  mappedStatus: PaymentStatus;
  /** True when the provider amount matches the Chess Manager amount. */
  amountMatches: boolean;
}

/**
 * Retrieves and normalizes Cashfree payment status for a payment.
 *
 * It records the interaction and persists the provider references, and it does
 * NOT transition the payment or confirm the registration — the mapped status is
 * returned for inspection only. Payment/registration state changes belong to the
 * Phase 3 webhook/verification path.
 */
export async function refreshCashfreePaymentStatus(
  supabase: SupabaseClient,
  paymentId: string,
  driver: CashfreeGatewayDriver = createCashfreeGatewayDriver(),
): Promise<CashfreeStatusOutcome> {
  const payment = await loadGatewayPayment(supabase, paymentId);
  if (!payment) throw new CashfreeError("invalid_order", "The payment record does not exist.");
  if (!payment.provider_order_id) {
    throw new CashfreeError("invalid_order", "This payment has no Cashfree order to query.");
  }

  const snapshot = await driver.getPaymentStatus(payment.provider_order_id);
  const mappedStatus = gatewayOutcomeToPaymentStatus(snapshot.outcome);
  const expected = toAmount(payment.amount);
  const amountMatches =
    snapshot.amount === null ? false : Math.abs(snapshot.amount - expected) <= AMOUNT_EPSILON;

  // Provider references and the raw provider status only. `status`, `paid_at`
  // and the registration are deliberately untouched in this phase.
  const { error } = await supabase
    .from("registration_payments")
    .update({
      provider_payment_id: snapshot.providerPaymentId,
      provider_status: snapshot.providerStatus,
      failure_reason: snapshot.failureReason,
    })
    .eq("id", payment.id);
  if (error) console.error("[cashfree] provider reference write failed", error.message);

  await recordEvent(supabase, payment, CASHFREE_EVENT_STATUS_CHECKED, {
    provider_order_id: snapshot.providerOrderId,
    provider_payment_id: snapshot.providerPaymentId,
    provider_status: snapshot.providerStatus,
    outcome: snapshot.outcome,
    mapped_status: mappedStatus,
    amount_matches: amountMatches,
    environment: driver.environment,
  });

  return { snapshot, mappedStatus, amountMatches };
}
