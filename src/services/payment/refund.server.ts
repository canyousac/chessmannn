// Phase 8.4 — the server-authoritative refund workflow.
//
// Server-only by filename (`*.server.ts` is blocked from client bundles).
//
// This module is ORCHESTRATION ONLY. It owns no rule of its own:
//
//   eligibility, balance, idempotency, attempt number
//        → public.organizer_request_refund (SQL mirror of
//          src/lib/payment/refund.ts, executed against a LOCKED payment row)
//   provider execution
//        → the provider registry capability + the optional refund executor on
//          the driver (src/lib/payment/refundProvider.ts). No Cashfree type is
//          referenced except when actually constructing the Cashfree driver.
//   outcome → persisted status
//        → refundStatusForProviderOutcome (src/lib/payment/refundWorkflow.ts)
//   persistence of the outcome
//        → public.organizer_record_refund_result
//
// Invariants enforced by construction:
//   * the browser never decides how much is refundable — the amount it sends is
//     re-validated inside the locked transaction;
//   * a manual (non-gateway) payment can never reach a provider call: the SQL
//     function refuses it and the registry capability refuses it again here;
//   * the refund row is created BEFORE the provider call, so a lost response
//     leaves a reconcilable `processing` row instead of untracked money;
//   * an `unknown` provider answer is never recorded as failure and never
//     re-issued under a new key;
//   * neither the payment status nor the registration status is ever written.

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  providerSupportsRefunds,
  refundStatusForProviderOutcome,
  refundWorkflowCodeForProviderError,
  refundWorkflowErrorFrom,
  requiresReconciliation,
  supportsProviderRefunds,
  toMajorUnits,
  toMinorUnits,
  type PaymentMethod,
  type PaymentProviderId,
  type ProviderRefundExecutor,
  type ProviderRefundResult,
  type RefundStatus,
  type RefundWorkflowErrorCode,
} from "@/lib/payment";
import { REFUND_WORKFLOW_ERROR_MESSAGES } from "@/lib/payment";
import { ServerFnError } from "@/lib/server-error";

/* -------------------------------------------------------------------------- */
/* Errors                                                                      */
/* -------------------------------------------------------------------------- */

export class RefundWorkflowError extends ServerFnError {
  readonly code: RefundWorkflowErrorCode;
  constructor(code: RefundWorkflowErrorCode, status = 400) {
    super(REFUND_WORKFLOW_ERROR_MESSAGES[code], status);
    this.name = "RefundWorkflowError";
    this.code = code;
  }
}

const STATUS_FOR_CODE: Partial<Record<RefundWorkflowErrorCode, number>> = {
  REFUND_UNAUTHENTICATED: 401,
  REFUND_NOT_AUTHORIZED: 403,
  PAYMENT_NOT_FOUND: 404,
  REFUND_NOT_FOUND: 404,
  REFUND_ALREADY_PROCESSING: 409,
  REFUND_IDEMPOTENCY_CONFLICT: 409,
  REFUND_PROVIDER_ID_CONFLICT: 409,
  REFUND_PROVIDER_UNAVAILABLE: 503,
};

function workflowError(code: RefundWorkflowErrorCode): RefundWorkflowError {
  return new RefundWorkflowError(code, STATUS_FOR_CODE[code] ?? 400);
}

function fromRpcError(
  message: string | null | undefined,
  pgCode?: string | null,
): RefundWorkflowError {
  const code = refundWorkflowErrorFrom(message).code;
  if (code === "REFUND_UNKNOWN_ERROR") {
    // Server-side only. A database error message carries no keys, salts,
    // hashes or contact details; it is never sent to the browser.
    console.error(
      "[refund] unmapped_database_error",
      JSON.stringify({
        pg_code: pgCode ?? null,
        message: message ?? null,
        at: new Date().toISOString(),
      }),
    );
  }
  return workflowError(code);
}

/* -------------------------------------------------------------------------- */
/* Shapes                                                                      */
/* -------------------------------------------------------------------------- */

interface RefundReservation {
  created: boolean;
  refund_id: string;
  payment_id: string;
  status: RefundStatus;
  amount: string | number;
  currency: string;
  attempt: number;
  provider: PaymentProviderId;
  method: PaymentMethod;
  idempotency_key: string;
  provider_refund_id: string | null;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  remaining_amount: string | number | null;
}

export interface RefundExecutionResult {
  refundId: string;
  paymentId: string;
  status: RefundStatus;
  /** Integer minor units (paise). */
  amountMinor: number;
  currency: string;
  attempt: number;
  provider: PaymentProviderId;
  idempotencyKey: string;
  providerRefundId: string | null;
  providerStatus: string | null;
  /** True when this call replayed an existing refund instead of creating one. */
  replayed: boolean;
  /** True when the provider answer was inconclusive and needs reconciliation. */
  needsReconciliation: boolean;
  error: { code: RefundWorkflowErrorCode; message: string } | null;
}

export interface RefundExecutionInput {
  paymentId: string;
  /** Integer minor units (paise). Re-validated inside the locked transaction. */
  amountMinor: number;
  currency: string;
  reason: string;
  internalNote?: string | null;
  idempotencyKey?: string | null;
}

/** Injectable so tests never construct a real provider driver. */
export interface RefundExecutionDeps {
  resolveExecutor?: (provider: PaymentProviderId) => Promise<ProviderRefundExecutor | null>;
}

/* -------------------------------------------------------------------------- */
/* Provider resolution                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Registry-driven: the workflow asks "can this provider refund?" before it ever
 * imports provider code, and only then loads the matching driver. Adding
 * another gateway is a registry capability plus a case here — never a change to
 * the workflow's rules.
 */
async function defaultResolveExecutor(
  provider: PaymentProviderId,
): Promise<ProviderRefundExecutor | null> {
  if (!providerSupportsRefunds(provider)) return null;
  if (provider === "payu") {
    const [{ createPayuRefundDriver }, { resolveAppBaseUrl }] = await Promise.all([
      import("@/lib/payment/payu"),
      import("@/lib/notifications/app-base-url.server"),
    ]);
    const base = resolveAppBaseUrl();
    return createPayuRefundDriver({
      callbackUrl: base ? `${base.replace(/\/+$/, "")}/api/public/payment/payu-webhook` : null,
    });
  }
  if (provider !== "cashfree") return null;
  const { createCashfreeGatewayDriver } = await import("@/lib/payment/cashfree");
  const driver = createCashfreeGatewayDriver();
  return supportsProviderRefunds(driver) ? driver : null;
}

/* -------------------------------------------------------------------------- */
/* Persistence steps                                                           */
/* -------------------------------------------------------------------------- */

async function reserveRefund(
  supabase: SupabaseClient,
  input: RefundExecutionInput,
): Promise<RefundReservation> {
  const { data, error } = await supabase.rpc("organizer_request_refund", {
    _payment_id: input.paymentId,
    _amount: toMajorUnits(input.amountMinor),
    _currency: input.currency.trim().toUpperCase(),
    _reason: input.reason,
    _internal_note: input.internalNote ?? null,
    _idempotency_key: input.idempotencyKey ?? null,
  });
  if (error) throw fromRpcError(error.message, error.code);
  if (!data) throw workflowError("REFUND_UNKNOWN_ERROR");
  return data as RefundReservation;
}

async function recordResult(
  supabase: SupabaseClient,
  refundId: string,
  status: Exclude<RefundStatus, "requested">,
  options: {
    providerRefundId?: string | null;
    providerStatus?: string | null;
    note?: string | null;
  } = {},
): Promise<void> {
  const { error } = await supabase.rpc("organizer_record_refund_result", {
    _refund_id: refundId,
    _status: status,
    _provider_refund_id: options.providerRefundId ?? null,
    _provider_status: options.providerStatus ?? null,
    _note: options.note ?? null,
  });
  if (error) throw fromRpcError(error.message);
}

/* -------------------------------------------------------------------------- */
/* The workflow                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Execute ONE refund attempt end to end.
 *
 * Order of operations is the safety property: reserve (locked) → execute →
 * record. Anything that goes wrong before the provider call releases the
 * reservation by cancelling the refund row, so a configuration problem never
 * leaves money reserved forever.
 */
export async function executeRefund(
  supabase: SupabaseClient,
  input: RefundExecutionInput,
  deps: RefundExecutionDeps = {},
): Promise<RefundExecutionResult> {
  const reservation = await reserveRefund(supabase, input);

  const base = {
    refundId: reservation.refund_id,
    paymentId: reservation.payment_id,
    amountMinor: toMinorUnits(reservation.amount),
    currency: reservation.currency,
    attempt: reservation.attempt,
    provider: reservation.provider,
    idempotencyKey: reservation.idempotency_key,
    replayed: reservation.created === false,
  };

  // Idempotent replay: the refund already exists, so no second provider call is
  // made and no second row is created.
  if (!reservation.created) {
    return {
      ...base,
      status: reservation.status,
      providerRefundId: reservation.provider_refund_id,
      providerStatus: null,
      needsReconciliation: false,
      error: null,
    };
  }

  const cancel = async (code: RefundWorkflowErrorCode): Promise<never> => {
    // Nothing left the system, so the reservation is released rather than left
    // in flight blocking every future refund on this payment.
    await recordResult(supabase, reservation.refund_id, "cancelled", {
      note: REFUND_WORKFLOW_ERROR_MESSAGES[code],
    });
    throw workflowError(code);
  };

  // Defence in depth: the SQL function already refused a manual payment.
  if (reservation.method !== "gateway") await cancel("REFUND_MANUAL_PAYMENT");
  if (!providerSupportsRefunds(reservation.provider)) await cancel("REFUND_PROVIDER_UNSUPPORTED");
  if (!reservation.provider_order_id) await cancel("REFUND_MISSING_PROVIDER_REFERENCE");

  const resolve = deps.resolveExecutor ?? defaultResolveExecutor;
  const executor = await resolve(reservation.provider);
  if (!executor) await cancel("REFUND_PROVIDER_UNSUPPORTED");

  let result: ProviderRefundResult;
  try {
    result = await (executor as ProviderRefundExecutor).refund({
      provider: reservation.provider,
      method: reservation.method,
      providerOrderId: reservation.provider_order_id!,
      providerPaymentId: reservation.provider_payment_id,
      refundId: reservation.refund_id,
      amount: base.amountMinor,
      currency: reservation.currency,
      idempotencyKey: reservation.idempotency_key,
      reason: input.reason,
    });
  } catch {
    // A throwing adapter is treated exactly like an inconclusive answer: the
    // attempt stays in flight and is reconciled, never re-issued.
    await recordResult(supabase, reservation.refund_id, "processing", {
      note: REFUND_WORKFLOW_ERROR_MESSAGES.REFUND_PROVIDER_UNAVAILABLE,
    });
    return {
      ...base,
      status: "processing",
      providerRefundId: null,
      providerStatus: null,
      needsReconciliation: true,
      error: {
        code: "REFUND_PROVIDER_UNAVAILABLE",
        message: REFUND_WORKFLOW_ERROR_MESSAGES.REFUND_PROVIDER_UNAVAILABLE,
      },
    };
  }

  const status = refundStatusForProviderOutcome(result.outcome);
  await recordResult(supabase, reservation.refund_id, status, {
    providerRefundId: result.providerRefundId,
    providerStatus: result.providerStatus,
    note: result.error?.message ?? null,
  });

  const error = result.error
    ? {
        code: refundWorkflowCodeForProviderError(result.error.code),
        message: result.error.message,
      }
    : null;

  return {
    ...base,
    status,
    providerRefundId: result.providerRefundId,
    providerStatus: result.providerStatus,
    needsReconciliation: requiresReconciliation(result.outcome),
    error,
  };
}

/* -------------------------------------------------------------------------- */
/* Reads                                                                       */
/* -------------------------------------------------------------------------- */

export const REFUND_ROW_COLUMNS =
  "id, payment_id, registration_id, organization_id, tournament_id, provider, method, amount, currency, status, reason, internal_note, requested_by, decided_at, provider_refund_id, provider_status, provider_idempotency_key, attempt, created_at, updated_at";

export interface PaymentRefundRow {
  id: string;
  payment_id: string;
  provider: PaymentProviderId;
  method: PaymentMethod;
  amount: string | number;
  currency: string;
  status: RefundStatus;
  reason: string;
  internal_note: string | null;
  provider_refund_id: string | null;
  provider_status: string | null;
  provider_idempotency_key: string;
  attempt: number;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Organization-scoped by RLS: a cross-organization read returns nothing. */
export async function listRefundsForPayment(
  supabase: SupabaseClient,
  paymentId: string,
): Promise<PaymentRefundRow[]> {
  const { data, error } = await supabase
    .from("registration_payment_refunds")
    .select(REFUND_ROW_COLUMNS)
    .eq("payment_id", paymentId)
    .order("created_at", { ascending: false });
  if (error) throw fromRpcError(error.message);
  return (data ?? []) as PaymentRefundRow[];
}

/* -------------------------------------------------------------------------- */
/* Phase 11 — PayU reconciliation (organizer-triggered)                        */
/* -------------------------------------------------------------------------- */

export interface RefundReconcileDeps {
  checkPayuStatus?: (requestId: string) => Promise<{
    outcome: "succeeded" | "failed" | "processing" | "unknown";
    status: string;
  } | null>;
}

export interface RefundReconcileResult {
  refundId: string;
  status: RefundStatus;
  /** What the provider check concluded; `unavailable` means retry later. */
  check: "succeeded" | "failed" | "processing" | "unavailable" | "not_applicable";
}

/**
 * Asks PayU's check_action_status for a `processing` PayU refund and records a
 * terminal answer through the organizer RPC (RLS + org-admin enforced). Never
 * creates a refund and never re-issues one.
 */
export async function reconcileRefund(
  supabase: SupabaseClient,
  refundId: string,
  deps: RefundReconcileDeps = {},
): Promise<RefundReconcileResult> {
  const { data, error } = await supabase
    .from("registration_payment_refunds")
    .select("id, provider, status, provider_refund_id")
    .eq("id", refundId)
    .maybeSingle();
  if (error) throw fromRpcError(error.message);
  const row = data as {
    id: string;
    provider: PaymentProviderId;
    status: RefundStatus;
    provider_refund_id: string | null;
  } | null;
  if (!row) throw workflowError("REFUND_NOT_FOUND");
  if (row.provider !== "payu") throw workflowError("REFUND_PROVIDER_UNSUPPORTED");
  if (row.status !== "processing" || !row.provider_refund_id) {
    return { refundId: row.id, status: row.status, check: "not_applicable" };
  }
  const check =
    deps.checkPayuStatus ??
    (async (id: string) => {
      const { createPayuRefundDriver } = await import("@/lib/payment/payu");
      return createPayuRefundDriver().checkStatus(id);
    });
  let rec: Awaited<ReturnType<typeof check>>;
  try {
    rec = await check(row.provider_refund_id);
  } catch (cause) {
    // Timeout / network / provider error: the refund stays processing.
    console.error(
      "[refund] reconcile_check_failed",
      cause instanceof Error ? cause.message : "unknown",
    );
    return { refundId: row.id, status: row.status, check: "unavailable" };
  }
  if (!rec || rec.outcome === "unknown") {
    return { refundId: row.id, status: row.status, check: "unavailable" };
  }
  if (rec.outcome === "processing") {
    return { refundId: row.id, status: row.status, check: "processing" };
  }
  await recordResult(supabase, row.id, rec.outcome, {
    providerRefundId: row.provider_refund_id,
    providerStatus: rec.status.toUpperCase(),
  });
  return { refundId: row.id, status: rec.outcome, check: rec.outcome };
}
