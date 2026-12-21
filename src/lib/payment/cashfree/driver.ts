// Cashfree Phase 2 — the Cashfree hosted-checkout driver.
//
// Implements the EXISTING Phase 1 `PaymentGatewayDriver` contract
// (`src/lib/payment/gateway.ts`). No new gateway interface, no new provider
// registry, no new payment service.
//
// Endpoints (current official contract, sandbox base https://sandbox.cashfree.com/pg):
//   POST /orders                        — create an order, returns payment_session_id
//   GET  /orders/{order_id}/payments    — payments for one order
//
// Server-side only: the driver reads its credentials from the environment inside
// its own methods and is never imported by browser code. Phase 3 adds webhook
// signature verification (`verifyWebhook`), which is the ONLY way an inbound
// provider callback can be trusted.

import {
  gatewayOutcomeToPaymentStatus,
  type GatewayOrderRequest,
  type GatewayOrderResult,
  type GatewayPaymentSnapshot,
  type GatewayWebhookVerification,
  type PaymentGatewayDriver,
} from "../gateway";
import type { PaymentProviderId, PaymentStatus } from "../types";
import {
  cashfreeAuthHeaders,
  cashfreeOrderEndpoint,
  cashfreeOrderPaymentsEndpoint,
  cashfreeOrderRefundsEndpoint,
  cashfreeOrdersEndpoint,
  resolveCashfreeConfig,
  type CashfreeConfig,
  type CashfreeEnv,
} from "./config";
import type { ProviderRefundRequest, ProviderRefundResult } from "../refundProvider";
import { providerRefundError } from "../refundProvider";
import { buildCashfreeCustomerDetails, type CashfreeCustomerDetails } from "./customer";
import {
  buildCashfreeRefundBody,
  cashfreeRefundErrorResult,
  cashfreeRefundRejectionResult,
  normalizeCashfreeRefundResponse,
  validateCashfreeRefundRequest,
  type CashfreeRefundResponse,
} from "./refund";
import { CashfreeError, redactPayload } from "./errors";
import { normalizeCashfreeStatus } from "./status";
import { verifyCashfreeWebhook, type CashfreeWebhookVerificationResult } from "./webhook";

/** Injectable fetch, so tests mock Cashfree and never touch the network. */
export type CashfreeFetch = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}>;

interface CashfreeOrderResponse {
  cf_order_id?: number | string;
  order_id?: string;
  order_status?: string;
  payment_session_id?: string;
  order_amount?: number | string;
  order_currency?: string;
  message?: string;
  code?: string;
  type?: string;
}

interface CashfreePaymentEntity {
  cf_payment_id?: number | string;
  order_id?: string;
  payment_status?: string;
  payment_amount?: number | string;
  payment_currency?: string;
  payment_time?: string;
  payment_completion_time?: string;
  error_details?: { error_description?: string; error_code?: string } | null;
}

/** What the driver needs beyond the shared `GatewayOrderRequest`. */
export interface CashfreeOrderContext {
  customer: {
    customerId: string;
    name: string | null | undefined;
    email: string | null | undefined;
    phone: string | null | undefined;
  };
  /** Optional non-sensitive note stored on the Cashfree order. */
  note?: string | null;
}

export interface CashfreeDriverOptions {
  env?: CashfreeEnv;
  fetchImpl?: CashfreeFetch;
  /** Injected clock, for deterministic tests. */
  now?: () => Date;
}

const CASHFREE_ORDER_ID = /^[A-Za-z0-9_-]{3,50}$/;

function defaultFetch(): CashfreeFetch {
  return (input, init) => fetch(input, init as RequestInit) as unknown as ReturnType<CashfreeFetch>;
}

export class CashfreeGatewayDriver implements PaymentGatewayDriver {
  readonly provider: PaymentProviderId = "cashfree";

  private readonly options: CashfreeDriverOptions;
  /** Customer/context for the order currently being created. */
  private context: CashfreeOrderContext | null = null;

  constructor(options: CashfreeDriverOptions = {}) {
    this.options = options;
  }

  /** Resolved configuration. Throws a configuration error rather than guessing. */
  config(): CashfreeConfig {
    const { config, missing, reason } = resolveCashfreeConfig(this.options.env);
    if (!config) {
      throw new CashfreeError(
        "missing_configuration",
        reason ?? "Cashfree is not configured on this server.",
        { details: missing.map((name) => `${name} is not set`) },
      );
    }
    return config;
  }

  get environment(): string {
    return this.config().environment;
  }

  /**
   * Order creation needs the payer identity, which is not part of the shared
   * `GatewayOrderRequest`. `createOrderFor` is the call the server orchestration
   * uses; `createOrder` satisfies the shared interface and requires the context
   * to have been supplied via `withContext`.
   */
  withContext(context: CashfreeOrderContext): this {
    this.context = context;
    return this;
  }

  async createOrder(request: GatewayOrderRequest): Promise<GatewayOrderResult> {
    if (!this.context) {
      throw new CashfreeError(
        "invalid_customer",
        "Cashfree order creation requires server-resolved customer details.",
      );
    }
    return this.createOrderFor(request, this.context);
  }

  async createOrderFor(
    request: GatewayOrderRequest,
    context: CashfreeOrderContext,
  ): Promise<GatewayOrderResult> {
    const config = this.config();

    if (!CASHFREE_ORDER_ID.test(request.orderId)) {
      throw new CashfreeError(
        "invalid_order",
        "The generated order id is not a valid Cashfree order id.",
        {
          details: [`order id length ${request.orderId.length}`],
        },
      );
    }
    assertValidAmount(request.amount);
    const currency = assertValidCurrency(request.currency);
    const returnUrl = assertValidReturnUrl(request.returnUrl);
    // Cashfree only delivers webhooks for an order when a notify URL is known
    // (order_meta.notify_url, or the dashboard-configured URL as a fallback).
    const notifyUrl = request.notifyUrl ? assertValidNotifyUrl(request.notifyUrl) : null;
    const customer: CashfreeCustomerDetails = buildCashfreeCustomerDetails(context.customer);

    const body = {
      order_id: request.orderId,
      order_amount: Number(request.amount.toFixed(2)),
      order_currency: currency,
      customer_details: customer,
      order_meta: {
        return_url: returnUrl,
        ...(notifyUrl ? { notify_url: notifyUrl } : {}),
      },
      ...(context.note ? { order_note: context.note.slice(0, 200) } : {}),
    };

    const parsed = await this.request<CashfreeOrderResponse>(cashfreeOrdersEndpoint(config), {
      method: "POST",
      headers: {
        ...cashfreeAuthHeaders(config),
        "content-type": "application/json",
        // Cashfree's replay guard, carrying the Phase 1 idempotency key.
        "x-idempotency-key": request.idempotencyKey,
      },
      body: JSON.stringify(body),
      timeoutMs: config.timeoutMs,
    });

    const sessionId =
      typeof parsed.payment_session_id === "string" ? parsed.payment_session_id : null;
    if (!sessionId) {
      throw new CashfreeError(
        "malformed_response",
        "Cashfree did not return a payment session id for the created order.",
      );
    }

    return {
      providerOrderId: typeof parsed.order_id === "string" ? parsed.order_id : request.orderId,
      paymentSessionId: sessionId,
      // Cashfree hosted checkout is opened by the JS SDK with the session id;
      // it does not issue a redirect URL for this flow.
      checkoutUrl: null,
      providerStatus: typeof parsed.order_status === "string" ? parsed.order_status : null,
    };
  }

  /**
   * Phase 5. Reads an EXISTING order to obtain its payment session id, so a
   * resumed checkout reopens the same order instead of creating a second one.
   * Returns null when Cashfree no longer offers a session for the order.
   */
  async getPaymentSessionId(providerOrderId: string): Promise<string | null> {
    const config = this.config();
    if (!CASHFREE_ORDER_ID.test(providerOrderId)) {
      throw new CashfreeError("invalid_order", "Not a valid Cashfree order id.");
    }
    const parsed = await this.request<CashfreeOrderResponse>(
      cashfreeOrderEndpoint(config, providerOrderId),
      { method: "GET", headers: cashfreeAuthHeaders(config), timeoutMs: config.timeoutMs },
    );
    return typeof parsed.payment_session_id === "string" ? parsed.payment_session_id : null;
  }

  async getPaymentStatus(providerOrderId: string): Promise<GatewayPaymentSnapshot> {
    const config = this.config();
    if (!CASHFREE_ORDER_ID.test(providerOrderId)) {
      throw new CashfreeError("invalid_order", "Not a valid Cashfree order id.");
    }

    const parsed = await this.request<CashfreePaymentEntity[] | CashfreePaymentEntity>(
      cashfreeOrderPaymentsEndpoint(config, providerOrderId),
      {
        method: "GET",
        headers: cashfreeAuthHeaders(config),
        timeoutMs: config.timeoutMs,
      },
    );

    const payments = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    if (payments.length === 0) {
      // A created order with no payment attempt yet. Not an error.
      return {
        providerOrderId,
        providerPaymentId: null,
        providerStatus: "NOT_ATTEMPTED",
        outcome: "created",
        amount: null,
        currency: null,
        paidAt: null,
        failureReason: null,
      };
    }

    const chosen = pickAuthoritativePayment(payments);
    const rawStatus = (chosen.payment_status ?? "").trim().toUpperCase() || "PENDING";
    const outcome = normalizeCashfreeStatus(rawStatus);
    const amount = toNumberOrNull(chosen.payment_amount);

    return {
      providerOrderId,
      providerPaymentId: chosen.cf_payment_id != null ? String(chosen.cf_payment_id) : null,
      providerStatus: rawStatus,
      outcome,
      amount,
      currency: typeof chosen.payment_currency === "string" ? chosen.payment_currency : null,
      paidAt:
        outcome === "paid" ? (chosen.payment_completion_time ?? chosen.payment_time ?? null) : null,
      failureReason: chosen.error_details?.error_description ?? null,
    };
  }

  /**
   * Phase 8.3 — execute ONE refund attempt against Cashfree.
   *
   * Contract notes:
   *  * the Cashfree ORDER id is the provider-side reference (`providerOrderId`);
   *  * the caller's Phase 8.1 idempotency key is used verbatim as Cashfree's
   *    `refund_id` and as the `x-idempotency-key` header — the adapter never
   *    generates a key and never retries;
   *  * a manual (`method !== "gateway"`) or non-Cashfree request is refused
   *    BEFORE any HTTP call;
   *  * production is refused here as well as by the config layer, so a refund
   *    can only ever be issued against the sandbox endpoint;
   *  * provider failures are returned as a normalized result, never thrown; a
   *    timeout yields `unknown`, never a fabricated success or failure.
   */
  async refund(request: ProviderRefundRequest): Promise<ProviderRefundResult> {
    const rejection = validateCashfreeRefundRequest(request);
    if (rejection) return cashfreeRefundRejectionResult(request, rejection);

    let config: CashfreeConfig;
    try {
      config = this.config();
    } catch (error) {
      return cashfreeRefundErrorResult(request, error);
    }

    // Sandbox-only, by contract. Phase 8.3 must not be able to move real money.
    if (config.environment !== "sandbox") {
      return {
        provider: "cashfree",
        outcome: "failed",
        providerRefundId: null,
        providerStatus: null,
        idempotencyKey: request.idempotencyKey,
        error: providerRefundError(
          "authentication_error",
          "Cashfree refunds are sandbox-only; production refunds are not enabled.",
          { providerCode: "production_not_allowed" },
        ),
      };
    }

    try {
      const parsed = await this.request<CashfreeRefundResponse>(
        cashfreeOrderRefundsEndpoint(config, request.providerOrderId.trim()),
        {
          method: "POST",
          headers: {
            ...cashfreeAuthHeaders(config),
            "content-type": "application/json",
            "x-idempotency-key": request.idempotencyKey,
          },
          body: JSON.stringify(buildCashfreeRefundBody(request)),
          timeoutMs: config.timeoutMs,
        },
      );
      return normalizeCashfreeRefundResponse(request, parsed);
    } catch (error) {
      return cashfreeRefundErrorResult(request, error);
    }
  }

  /**
   * Phase 3. Verifies the base64 HMAC-SHA256 signature against the RAW body
   * before the JSON is parsed. A missing secret, a bad signature or a replayed
   * timestamp all refuse; nothing about the payload is trusted until then.
   */
  async verifyWebhook(input: {
    rawBody: string;
    headers: Readonly<Record<string, string>>;
  }): Promise<GatewayWebhookVerification> {
    const { valid, event, reason } = this.verifyWebhookDetailed(input);
    return { valid, event, reason };
  }

  /**
   * Same check as `verifyWebhook`, but also returns the parsed payload and a
   * machine-readable failure code for the server orchestration and its logs.
   */
  verifyWebhookDetailed(input: {
    rawBody: string;
    headers: Readonly<Record<string, string>>;
    nowMs?: number;
  }): CashfreeWebhookVerificationResult {
    return verifyCashfreeWebhook({
      rawBody: input.rawBody,
      headers: input.headers,
      ...(this.options.env ? { env: this.options.env } : {}),
      ...(input.nowMs === undefined
        ? this.options.now
          ? { nowMs: this.options.now().getTime() }
          : {}
        : { nowMs: input.nowMs }),
    });
  }

  /** Convenience: the existing status mapping, unchanged. */
  toPaymentStatus(snapshot: GatewayPaymentSnapshot): PaymentStatus {
    return gatewayOutcomeToPaymentStatus(snapshot.outcome);
  }

  private async request<T>(
    url: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body?: string;
      timeoutMs: number;
    },
  ): Promise<T> {
    const fetchImpl = this.options.fetchImpl ?? defaultFetch();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs);

    let status = 0;
    let raw = "";
    try {
      const response = await fetchImpl(url, {
        method: init.method,
        headers: init.headers,
        ...(init.body === undefined ? {} : { body: init.body }),
        signal: controller.signal,
      });
      status = response.status;
      raw = await response.text().catch(() => "");

      let parsed: unknown = null;
      if (raw.trim().length > 0) {
        try {
          parsed = JSON.parse(raw) as unknown;
        } catch {
          throw new CashfreeError("malformed_response", "Cashfree returned a non-JSON response.", {
            status,
          });
        }
      }

      if (!response.ok) throw this.toHttpError(status, parsed);
      if (parsed === null) {
        throw new CashfreeError("malformed_response", "Cashfree returned an empty response body.", {
          status,
        });
      }
      return parsed as T;
    } catch (error) {
      if (error instanceof CashfreeError) throw error;
      if (isAbort(error)) {
        throw new CashfreeError("timeout", "The Cashfree request timed out.", {
          details: [`timeout ${init.timeoutMs}ms`],
        });
      }
      throw new CashfreeError("network_error", "Cashfree could not be reached.", {
        details: [error instanceof Error ? error.message : String(error)],
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private toHttpError(status: number, parsed: unknown): CashfreeError {
    const payload = (parsed ?? {}) as CashfreeOrderResponse;
    const providerCode = typeof payload.code === "string" ? payload.code : null;
    const message = typeof payload.message === "string" ? payload.message : null;

    if (status === 401 || status === 403) {
      return new CashfreeError("invalid_credentials", "Cashfree rejected the server credentials.", {
        status,
        providerCode,
      });
    }
    if (status === 409 || providerCode === "order_already_exists") {
      return new CashfreeError(
        "duplicate_order",
        "A Cashfree order already exists for this payment.",
        {
          status,
          providerCode,
        },
      );
    }
    if (status === 404) {
      return new CashfreeError("invalid_order", "Cashfree does not know this order.", {
        status,
        providerCode,
      });
    }
    if (status >= 500) {
      return new CashfreeError("provider_error", "Cashfree is currently unavailable.", {
        status,
        providerCode,
      });
    }
    if (status >= 400) {
      return new CashfreeError(
        "provider_error",
        message ? `Cashfree rejected the request: ${message}` : "Cashfree rejected the request.",
        { status, providerCode, details: [JSON.stringify(redactPayload(parsed))] },
      );
    }
    return new CashfreeError("unexpected_status", `Cashfree returned HTTP ${status}.`, { status });
  }
}

function isAbort(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === "AbortError") ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      (error as { name?: string }).name === "AbortError")
  );
}

function toNumberOrNull(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * An order can carry several payment attempts. A SUCCESS is authoritative;
 * otherwise the most recently reported attempt wins.
 */
function pickAuthoritativePayment(
  payments: readonly CashfreePaymentEntity[],
): CashfreePaymentEntity {
  const success = payments.find((p) => (p.payment_status ?? "").toUpperCase() === "SUCCESS");
  if (success) return success;
  const pending = payments.find((p) => (p.payment_status ?? "").toUpperCase() === "PENDING");
  if (pending) return pending;
  return payments[payments.length - 1] as CashfreePaymentEntity;
}

function assertValidAmount(amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new CashfreeError(
      "invalid_amount",
      "A Cashfree order needs a positive server-derived amount.",
    );
  }
  if (Math.round(amount * 100) !== Number((amount * 100).toFixed(0))) {
    throw new CashfreeError(
      "invalid_amount",
      "The amount has more precision than the currency allows.",
    );
  }
}

function assertValidCurrency(currency: string): string {
  const value = (currency ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(value)) {
    throw new CashfreeError("invalid_amount", "A Cashfree order needs an ISO-4217 currency code.");
  }
  return value;
}

function assertValidReturnUrl(url: string): string {
  const value = (url ?? "").trim();
  if (!/^https?:\/\//i.test(value)) {
    throw new CashfreeError(
      "invalid_return_url",
      "The Cashfree return URL must be an absolute http(s) URL.",
    );
  }
  return value;
}

/**
 * The notify URL is the provider's server-to-server callback. It must be an
 * absolute https URL: an http callback would carry a signed payment
 * notification over an unencrypted hop.
 */
function assertValidNotifyUrl(url: string): string {
  const value = (url ?? "").trim();
  if (!/^https:\/\//i.test(value)) {
    throw new CashfreeError(
      "invalid_return_url",
      "The Cashfree notify URL must be an absolute https URL.",
    );
  }
  return value;
}

/** Factory, mirroring the WhatsApp provider's construction convention. */
export function createCashfreeGatewayDriver(
  options: CashfreeDriverOptions = {},
): CashfreeGatewayDriver {
  return new CashfreeGatewayDriver(options);
}
