// Cashfree Phase 2 — configuration (sandbox only by default).
//
// Configuration comes from server-side environment variables ONLY. Nothing is
// hardcoded except the two official Cashfree API bases, and no credential can
// reach the browser bundle: every reader below runs inside the driver, which is
// only ever constructed on the server.
//
// Naming follows the existing WhatsApp provider convention
// (`src/lib/notifications/whatsapp/config.ts`): a `resolve*Config` function that
// never throws, returning the missing variable names instead.

/** Cashfree environments this provider understands. */
export type CashfreeEnvironment = "sandbox" | "production";

/** Official API bases. Sandbox is the default and the only one Phase 2 uses. */
export const CASHFREE_SANDBOX_BASE_URL = "https://sandbox.cashfree.com/pg";
export const CASHFREE_PRODUCTION_BASE_URL = "https://api.cashfree.com/pg";

/** Current documented Cashfree API version header value. */
export const CASHFREE_DEFAULT_API_VERSION = "2025-01-01";

/** Default outbound request timeout, in milliseconds. */
export const CASHFREE_DEFAULT_TIMEOUT_MS = 15_000;

export interface CashfreeConfig {
  environment: CashfreeEnvironment;
  /** Resolved API base, e.g. `https://sandbox.cashfree.com/pg`. */
  baseUrl: string;
  /** `x-api-version` header value. */
  apiVersion: string;
  appId: string;
  secretKey: string;
  timeoutMs: number;
}

export interface CashfreeConfigResult {
  config: CashfreeConfig | null;
  /** Names of required variables that were missing or blank. */
  missing: readonly string[];
  /** Why configuration was refused, when it was refused for a non-missing reason. */
  reason: string | null;
}

export const CASHFREE_REQUIRED_ENV_VARS = ["CASHFREE_APP_ID", "CASHFREE_SECRET_KEY"] as const;

export type CashfreeEnv = Record<string, string | undefined>;

function processEnv(): CashfreeEnv {
  if (typeof process !== "undefined" && process.env) return process.env as CashfreeEnv;
  return {};
}

function read(env: CashfreeEnv, name: string): string {
  return (env[name] ?? "").trim();
}

/**
 * `CASHFREE_ENV` selects the environment. Anything other than the literal
 * string `production` resolves to sandbox, so a typo, an empty value or an
 * unset variable can never reach production. Production additionally requires
 * an explicit `CASHFREE_ALLOW_PRODUCTION=true` acknowledgement.
 */
export function resolveCashfreeEnvironment(env: CashfreeEnv = processEnv()): CashfreeEnvironment {
  return read(env, "CASHFREE_ENV").toLowerCase() === "production" ? "production" : "sandbox";
}

export function cashfreeBaseUrlFor(environment: CashfreeEnvironment): string {
  return environment === "production" ? CASHFREE_PRODUCTION_BASE_URL : CASHFREE_SANDBOX_BASE_URL;
}

/** Strips trailing slashes so `.../pg/` and `.../pg` compare equal. */
function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

/**
 * Phase 6.2 — `CASHFREE_API_BASE_URL` is a pin, not an override.
 *
 * The only accepted value is the official endpoint for the ALREADY resolved
 * environment (trailing slashes ignored). Everything else — the other
 * environment's official endpoint, an arbitrary host, an `http://` URL, a
 * malformed string — is refused, so no credential-bearing request can ever be
 * addressed to a non-canonical host. Refusal is returned, never thrown: the
 * caller sees the existing fail-closed `config: null` contract.
 */
export function resolveCashfreeBaseUrl(
  environment: CashfreeEnvironment,
  rawOverride: string,
): { baseUrl: string; reason: null } | { baseUrl: null; reason: string } {
  const canonical = cashfreeBaseUrlFor(environment);
  if (rawOverride === "") return { baseUrl: canonical, reason: null };

  const candidate = normalizeBaseUrl(rawOverride);
  if (candidate === canonical) return { baseUrl: canonical, reason: null };

  return {
    baseUrl: null,
    reason:
      `CASHFREE_API_BASE_URL does not match the official Cashfree ${environment} endpoint ` +
      `(${canonical}). Unset it, or set it to exactly that value.`,
  };
}

function positiveInt(raw: string, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/**
 * Resolves configuration from the environment. Never throws: a missing or
 * refused configuration yields `config: null`, so the caller reports a clear
 * configuration error instead of silently falling back to another environment.
 */
export function resolveCashfreeConfig(env: CashfreeEnv = processEnv()): CashfreeConfigResult {
  const environment = resolveCashfreeEnvironment(env);

  if (environment === "production" && read(env, "CASHFREE_ALLOW_PRODUCTION") !== "true") {
    return {
      config: null,
      missing: [],
      reason:
        "Cashfree production requires CASHFREE_ALLOW_PRODUCTION=true; sandbox is the supported environment.",
    };
  }

  const missing = CASHFREE_REQUIRED_ENV_VARS.filter((name) => read(env, name) === "");
  if (missing.length > 0) return { config: null, missing, reason: null };

  const base = resolveCashfreeBaseUrl(environment, read(env, "CASHFREE_API_BASE_URL"));
  if (base.baseUrl === null) return { config: null, missing: [], reason: base.reason };

  return {
    missing: [],
    reason: null,
    config: {
      environment,
      baseUrl: base.baseUrl,
      apiVersion: read(env, "CASHFREE_API_VERSION") || CASHFREE_DEFAULT_API_VERSION,
      appId: read(env, "CASHFREE_APP_ID"),
      secretKey: read(env, "CASHFREE_SECRET_KEY"),
      timeoutMs: positiveInt(read(env, "CASHFREE_TIMEOUT_MS"), CASHFREE_DEFAULT_TIMEOUT_MS),
    },
  };
}

/** `POST {base}/orders` — order creation. */
export function cashfreeOrdersEndpoint(config: CashfreeConfig): string {
  return `${config.baseUrl}/orders`;
}

/** `GET {base}/orders/{order_id}` — one order, including its payment session. */
export function cashfreeOrderEndpoint(config: CashfreeConfig, orderId: string): string {
  return `${config.baseUrl}/orders/${encodeURIComponent(orderId)}`;
}

/** `GET {base}/orders/{order_id}/payments` — payments for one order. */
export function cashfreeOrderPaymentsEndpoint(config: CashfreeConfig, orderId: string): string {
  return `${config.baseUrl}/orders/${encodeURIComponent(orderId)}/payments`;
}

/**
 * `POST {base}/orders/{order_id}/refunds` — Phase 8.3 refund creation.
 * Cashfree refunds are addressed by the ORDER, not by the internal payment id.
 */
export function cashfreeOrderRefundsEndpoint(config: CashfreeConfig, orderId: string): string {
  return `${config.baseUrl}/orders/${encodeURIComponent(orderId)}/refunds`;
}

/** `GET {base}/orders/{order_id}/refunds/{refund_id}` — one refund. */
export function cashfreeOrderRefundEndpoint(
  config: CashfreeConfig,
  orderId: string,
  refundId: string,
): string {
  return `${config.baseUrl}/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`;
}

/**
 * Authentication headers from the current official contract. Built here so no
 * call site ever assembles a credential header by hand.
 */
export function cashfreeAuthHeaders(config: CashfreeConfig): Record<string, string> {
  return {
    "x-client-id": config.appId,
    "x-client-secret": config.secretKey,
    "x-api-version": config.apiVersion,
    accept: "application/json",
  };
}

/** Header names that must never be logged or persisted. */
export const CASHFREE_SENSITIVE_HEADERS: readonly string[] = Object.freeze([
  "x-client-secret",
  "x-client-id",
  "authorization",
]);
