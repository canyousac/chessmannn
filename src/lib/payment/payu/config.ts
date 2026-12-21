// Phase 9.1 — PayU configuration (server-side only, test by default).
//
// Mirrors the Cashfree convention: a `resolve*Config` that never throws and
// reports missing variable names instead. Live mode needs BOTH `PAYU_MODE=live`
// and `PAYU_ALLOW_LIVE=true`, so a typo can never reach production.

export type PayuMode = "test" | "live";

/** Official PayU Hosted Checkout endpoints. */
export const PAYU_TEST_BASE_URL = "https://test.payu.in";
export const PAYU_LIVE_BASE_URL = "https://secure.payu.in";

export const PAYU_REQUIRED_ENV_VARS = ["PAYU_KEY", "PAYU_SALT"] as const;

export interface PayuConfig {
  mode: PayuMode;
  baseUrl: string;
  key: string;
  salt: string;
  /** Optional dashboard merchant id — informational, never used for hashing. */
  merchantId: string | null;
}

export interface PayuConfigResult {
  config: PayuConfig | null;
  missing: readonly string[];
  reason: string | null;
}

export type PayuEnv = Record<string, string | undefined>;

function processEnv(): PayuEnv {
  if (typeof process !== "undefined" && process.env) return process.env as PayuEnv;
  return {};
}

function read(env: PayuEnv, name: string): string {
  return (env[name] ?? "").trim();
}

/** Anything other than the literal `live` resolves to test. */
export function resolvePayuMode(env: PayuEnv = processEnv()): PayuMode {
  return read(env, "PAYU_MODE").toLowerCase() === "live" ? "live" : "test";
}

export function payuBaseUrlFor(mode: PayuMode): string {
  return mode === "live" ? PAYU_LIVE_BASE_URL : PAYU_TEST_BASE_URL;
}

/** Hosted Checkout form target: `{base}/_payment`. */
export function payuPaymentEndpoint(config: PayuConfig): string {
  return `${config.baseUrl}/_payment`;
}

export function resolvePayuConfig(env: PayuEnv = processEnv()): PayuConfigResult {
  const mode = resolvePayuMode(env);
  if (mode === "live" && read(env, "PAYU_ALLOW_LIVE") !== "true") {
    return {
      config: null,
      missing: [],
      reason: "PayU live mode requires PAYU_ALLOW_LIVE=true; test is the default mode.",
    };
  }
  const missing = PAYU_REQUIRED_ENV_VARS.filter((n) => read(env, n) === "");
  if (missing.length > 0) return { config: null, missing, reason: null };
  return {
    missing: [],
    reason: null,
    config: {
      mode,
      baseUrl: payuBaseUrlFor(mode),
      key: read(env, "PAYU_KEY"),
      salt: read(env, "PAYU_SALT"),
      merchantId: read(env, "PAYU_MERCHANT_ID") || null,
    },
  };
}

/** Safe, loggable view of a config — never includes the salt or key. */
export function describePayuConfig(result: PayuConfigResult): {
  configured: boolean;
  mode: PayuMode | null;
  missing: readonly string[];
  reason: string | null;
} {
  return {
    configured: result.config !== null,
    mode: result.config?.mode ?? null,
    missing: result.missing,
    reason: result.reason,
  };
}
