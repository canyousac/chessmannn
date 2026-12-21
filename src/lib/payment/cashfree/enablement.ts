// Cashfree Phase 5 — the sandbox-only enablement gate.
//
// Cashfree stays `available: false` in the provider registry (ADR: DECLARED is
// not ENABLED), so `isPaymentGatewayEnabled("cashfree")` is false globally and
// nothing about the provider is turned on for anyone by default.
//
// Phase 5 needs exactly one narrow escape hatch: a deployment that has opted in
// EXPLICITLY, with sandbox credentials, may offer the participant checkout. That
// opt-in is server-side configuration only (`process.env`), never a client flag,
// never a database row a user can influence, and it refuses outright when the
// resolved Cashfree environment is production.

import { resolveCashfreeConfig, type CashfreeEnv } from "./config";

/** Server env var that opts a deployment into the sandbox participant flow. */
export const CASHFREE_SANDBOX_CHECKOUT_ENV = "CASHFREE_SANDBOX_CHECKOUT";

export interface CashfreeCheckoutGate {
  /** True when the participant checkout may be offered. */
  enabled: boolean;
  /** Resolved provider environment, or null when unconfigured. */
  environment: "sandbox" | "production" | null;
  /** Machine-readable reason when disabled. Safe to log and to return. */
  reason: "enabled" | "not_opted_in" | "missing_credentials" | "production_not_allowed";
}

function optedIn(env: CashfreeEnv): boolean {
  const raw = env[CASHFREE_SANDBOX_CHECKOUT_ENV];
  return typeof raw === "string" && ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

/**
 * Resolves the gate. Reads configuration at call time (never at module scope),
 * because the serverless runtime injects env per request.
 */
export function resolveCashfreeCheckoutGate(
  env: CashfreeEnv = process.env as CashfreeEnv,
): CashfreeCheckoutGate {
  if (!optedIn(env)) return { enabled: false, environment: null, reason: "not_opted_in" };

  const resolved = resolveCashfreeConfig(env);
  if (!resolved.config) {
    // Either credentials are missing, or production was refused by the config
    // layer itself (which is also a "not sandbox-ready" answer).
    return { enabled: false, environment: null, reason: "missing_credentials" };
  }

  if (resolved.config.environment !== "sandbox") {
    // Phase 5 is sandbox-only, by contract. Production stays off even when
    // production credentials are present and the opt-in flag is set.
    return { enabled: false, environment: "production", reason: "production_not_allowed" };
  }

  return { enabled: true, environment: "sandbox", reason: "enabled" };
}

/** Convenience predicate. */
export function isCashfreeCheckoutEnabled(env: CashfreeEnv = process.env as CashfreeEnv): boolean {
  return resolveCashfreeCheckoutGate(env).enabled;
}
