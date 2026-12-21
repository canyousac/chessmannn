// Cashfree Phase 2 — provider status normalization.
//
// Cashfree payment statuses are mapped onto the EXISTING Phase 1
// `GatewayOutcome`, which the existing payment engine already maps onto the
// existing four `payment_status` values (see `src/lib/payment/gateway.ts`).
// There is deliberately no Cashfree-specific status model in the application.

import type { GatewayOutcome } from "../gateway";

/**
 * Statuses the current Cashfree documentation returns for the web checkout
 * flow. `order_status` values (ACTIVE / PAID / EXPIRED / TERMINATED) are
 * included because order creation reports through the same normalizer.
 */
export const CASHFREE_PAYMENT_STATUS_MAP: Readonly<Record<string, GatewayOutcome>> = Object.freeze({
  // payment statuses
  SUCCESS: "paid",
  PENDING: "pending",
  FLAGGED: "pending",
  NOT_ATTEMPTED: "created",
  FAILED: "failed",
  USER_DROPPED: "cancelled",
  CANCELLED: "cancelled",
  VOID: "cancelled",
  // order statuses
  PAID: "paid",
  ACTIVE: "created",
  EXPIRED: "cancelled",
  TERMINATED: "cancelled",
  TERMINATION_REQUESTED: "pending",
});

/**
 * Normalizes a raw Cashfree status. An unknown or absent status is NEVER
 * treated as success: it maps to `pending`, the safe non-terminal state, and the
 * raw value is preserved separately by the caller for support.
 */
export function normalizeCashfreeStatus(raw: string | null | undefined): GatewayOutcome {
  if (!raw) return "pending";
  return CASHFREE_PAYMENT_STATUS_MAP[raw.trim().toUpperCase()] ?? "pending";
}

/** True when the status is one this provider explicitly knows about. */
export function isKnownCashfreeStatus(raw: string | null | undefined): boolean {
  return Boolean(raw && raw.trim().toUpperCase() in CASHFREE_PAYMENT_STATUS_MAP);
}
