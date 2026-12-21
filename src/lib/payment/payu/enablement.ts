// Phase 9.2 / 9.5 — the PayU checkout gate.
//
// PayU stays `available: false` in the provider registry; this gate is the only
// way to offer it. Two explicit, mutually exclusive paths:
//   TEST: PAYU_MODE != live AND PAYU_TEST_CHECKOUT=true AND key+salt present.
//   LIVE: PAYU_MODE=live AND PAYU_ALLOW_LIVE=true AND key+salt present.
// PAYU_TEST_CHECKOUT never affects live: live without PAYU_ALLOW_LIVE=true is
// unavailable, and there is no fallback from live to test.

import { resolvePayuConfig, resolvePayuMode, type PayuEnv } from "./config";

export const PAYU_TEST_CHECKOUT_ENV = "PAYU_TEST_CHECKOUT";

export interface PayuCheckoutGate {
  enabled: boolean;
  mode: "test" | "live" | null;
  reason: "enabled" | "not_opted_in" | "missing_credentials" | "live_not_allowed";
}

function optedIn(env: PayuEnv): boolean {
  const raw = env[PAYU_TEST_CHECKOUT_ENV];
  return typeof raw === "string" && ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

export function resolvePayuCheckoutGate(env: PayuEnv = process.env as PayuEnv): PayuCheckoutGate {
  const mode = resolvePayuMode(env);
  if (mode === "live") {
    const resolved = resolvePayuConfig(env);
    if (resolved.reason) return { enabled: false, mode: "live", reason: "live_not_allowed" };
    if (!resolved.config || resolved.config.mode !== "live") {
      return { enabled: false, mode: "live", reason: "missing_credentials" };
    }
    return { enabled: true, mode: "live", reason: "enabled" };
  }
  if (!optedIn(env)) return { enabled: false, mode: null, reason: "not_opted_in" };
  const resolved = resolvePayuConfig(env);
  if (!resolved.config || resolved.config.mode !== "test") {
    return { enabled: false, mode: null, reason: "missing_credentials" };
  }
  return { enabled: true, mode: "test", reason: "enabled" };
}

export function isPayuCheckoutEnabled(env: PayuEnv = process.env as PayuEnv): boolean {
  return resolvePayuCheckoutGate(env).enabled;
}
