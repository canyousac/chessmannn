// Phase 8.4 — refund server workflow & authorization.
//
// No network, no Supabase, no Cashfree call. The database is a fake RPC client
// mirroring the Phase 8.4 SQL contract, the provider is a mocked executor, and
// the SQL guarantees themselves are asserted against the migration source that
// ships to the database (same shape as the Phase 5 / 7.2 tests).

import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  refundStatusForProviderOutcome,
  refundWorkflowCodeForProviderError,
  refundWorkflowErrorFrom,
  requiresReconciliation,
  toMajorUnits,
  toMinorUnits,
  type ProviderRefundResult,
} from "@/lib/payment";
import { executeRefund, RefundWorkflowError } from "@/services/payment/refund.server";
import { requestRefundSchema } from "@/services/payment/refund.schema";

const MIGRATION = readFileSync("db/migrations/20260858000000_refund_server_workflow.sql", "utf8");
const SQL = MIGRATION.split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

const PAYMENT_ID = "11111111-2222-4333-8444-555555555555";
const REFUND_ID = "99999999-8888-4777-a666-555555555555";
const ORDER_ID = "cmpay_11111111222233334444555555555555_1";

function reservation(overrides: Record<string, unknown> = {}) {
  return {
    created: true,
    refund_id: REFUND_ID,
    payment_id: PAYMENT_ID,
    status: "requested",
    amount: "500.00",
    currency: "INR",
    attempt: 1,
    provider: "cashfree",
    method: "gateway",
    idempotency_key: `cm_${PAYMENT_ID}_r1`,
    provider_refund_id: null,
    provider_order_id: ORDER_ID,
    provider_payment_id: "cf_pay_1",
    remaining_amount: "0.00",
    ...overrides,
  };
}

/** Fake Supabase: records every RPC and answers from a scripted table. */
function fakeSupabase(answers: Record<string, unknown | (() => unknown)>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    calls,
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      const answer = answers[fn];
      const data = typeof answer === "function" ? (answer as () => unknown)() : answer;
      if (data instanceof Error) {
        return Promise.resolve({ data: null, error: { message: data.message } });
      }
      return Promise.resolve({ data: data ?? null, error: null });
    },
  };
  return client as unknown as Parameters<typeof executeRefund>[0] & typeof client;
}

function providerResult(overrides: Partial<ProviderRefundResult> = {}): ProviderRefundResult {
  return {
    provider: "cashfree",
    outcome: "succeeded",
    providerRefundId: "cf_refund_1",
    providerStatus: "SUCCESS",
    idempotencyKey: `cm_${PAYMENT_ID}_r1`,
    error: null,
    ...overrides,
  };
}

function executor(result: ProviderRefundResult | Error) {
  const refund = vi.fn(async () => {
    if (result instanceof Error) throw result;
    return result;
  });
  return {
    executorFn: refund,
    deps: { resolveExecutor: async () => ({ provider: "cashfree" as const, refund }) },
  };
}

const input = {
  paymentId: PAYMENT_ID,
  amountMinor: 50_000,
  currency: "INR",
  reason: "Event cancelled",
};

/* -------------------------------------------------------------------------- */

describe("A. authorization is server-side and never trusts the caller", () => {
  it("refuses a caller who is not an organization admin, before any provider call", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: () => new Error('raise exception "REFUND_NOT_AUTHORIZED"'),
    });
    const { executorFn, deps } = executor(providerResult());

    await expect(executeRefund(supabase, input, deps)).rejects.toBeInstanceOf(RefundWorkflowError);
    expect(executorFn).not.toHaveBeenCalled();
    expect(supabase.calls.map((c) => c.fn)).toEqual(["organizer_request_refund"]);
  });

  it("refuses an unauthenticated call", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: () => new Error("REFUND_UNAUTHENTICATED"),
    });
    await expect(executeRefund(supabase, input, executor(providerResult()).deps)).rejects.toThrow(
      /Sign in/i,
    );
  });

  it("the database function is the authorization boundary, not the endpoint", () => {
    expect(SQL).toContain("public.is_org_member(pay.organization_id, 'admin')");
    expect(SQL).toContain("public.has_role(auth.uid(), 'admin')");
    expect(SQL).toContain("raise exception 'REFUND_NOT_AUTHORIZED'");
    expect(SQL).toContain("security invoker");
  });

  it("never grants execute to anon or public", () => {
    expect(SQL).toContain(
      "revoke all on function public.organizer_request_refund(uuid, numeric, text, text, text, text) from public",
    );
    expect(SQL).toMatch(
      /grant execute on function public\.organizer_request_refund[\s\S]*?to authenticated, service_role/,
    );
    expect(SQL).not.toContain("to anon");
  });
});

describe("B. eligibility and amount are re-validated server-side", () => {
  it("passes the caller amount as an exact decimal, never as a float total", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation(),
      organizer_record_refund_result: {},
    });
    await executeRefund(
      supabase,
      { ...input, amountMinor: 12_345 },
      executor(providerResult()).deps,
    );
    expect(supabase.calls[0]!.args["_amount"]).toBe(123.45);
    expect(supabase.calls[0]!.args["_currency"]).toBe("INR");
  });

  it("maps every database rejection onto a stable code", () => {
    const cases: [string, string][] = [
      ["PAYMENT_NOT_APPROVED", "PAYMENT_NOT_APPROVED"],
      ["PAYMENT_NOT_REFUNDABLE", "PAYMENT_NOT_REFUNDABLE"],
      ["REFUND_AMOUNT_EXCEEDS_REMAINING", "REFUND_AMOUNT_EXCEEDS_REMAINING"],
      ["REFUND_CURRENCY_MISMATCH", "REFUND_CURRENCY_MISMATCH"],
      ["REFUND_ALREADY_PROCESSING", "REFUND_ALREADY_PROCESSING"],
      ["something unexpected", "REFUND_UNKNOWN_ERROR"],
    ];
    for (const [message, code] of cases) {
      expect(refundWorkflowErrorFrom(message).code).toBe(code);
    }
  });

  it("computes the remaining balance from locked rows inside the transaction", () => {
    expect(SQL).toContain("from public.registration_payments where id = _payment_id for update");
    expect(SQL).toContain("where payment_id = _payment_id\n     for update");
    expect(SQL).toContain("remaining := pay.amount - succeeded_total - in_flight_total");
    expect(SQL).toContain("raise exception 'REFUND_AMOUNT_EXCEEDS_REMAINING'");
  });

  it("treats requested and processing refunds as in flight, exactly like the domain", () => {
    expect(SQL).toContain("status in ('requested', 'processing')");
    expect(SQL).toContain("raise exception 'REFUND_ALREADY_PROCESSING'");
  });

  it("validates request shape without duplicating refund rules", () => {
    expect(() => requestRefundSchema.parse({ ...{}, payment_id: PAYMENT_ID })).toThrow();
    const parsed = requestRefundSchema.parse({
      payment_id: PAYMENT_ID,
      amount_minor: 50_000,
      currency: "inr",
      reason: "Event cancelled",
    });
    expect(parsed.internal_note).toBeNull();
    expect(() =>
      requestRefundSchema.parse({
        payment_id: PAYMENT_ID,
        amount_minor: -1,
        currency: "INR",
        reason: "x",
      }),
    ).toThrow();
  });
});

describe("C. a manual payment can never reach the provider", () => {
  it("is refused by the database before any row is written", () => {
    const guard = SQL.indexOf("raise exception 'REFUND_MANUAL_PAYMENT'");
    expect(guard).toBeGreaterThan(-1);
    expect(SQL).toContain("if pay.method <> 'gateway' then");
    expect(guard).toBeLessThan(SQL.indexOf("insert into public.registration_payment_refunds"));
  });

  it("is refused again in the workflow, and the reservation is released", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation({ method: "upi_qr", provider: "qr_upi" }),
      organizer_record_refund_result: {},
    });
    const { executorFn, deps } = executor(providerResult());

    await expect(executeRefund(supabase, input, deps)).rejects.toThrow(/collected manually/i);
    expect(executorFn).not.toHaveBeenCalled();
    expect(supabase.calls[1]!.args["_status"]).toBe("cancelled");
  });

  it("releases the reservation when the payment has no provider reference", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation({ provider_order_id: null }),
      organizer_record_refund_result: {},
    });
    const { executorFn, deps } = executor(providerResult());
    await expect(executeRefund(supabase, input, deps)).rejects.toThrow(/provider reference/i);
    expect(executorFn).not.toHaveBeenCalled();
    expect(supabase.calls[1]!.args["_status"]).toBe("cancelled");
  });
});

describe("D. the provider is called exactly once, with the persisted key", () => {
  it("forwards the reserved key, order id and minor-unit amount", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation(),
      organizer_record_refund_result: {},
    });
    const { executorFn, deps } = executor(providerResult());
    await executeRefund(supabase, input, deps);

    expect(executorFn).toHaveBeenCalledTimes(1);
    const request = executorFn.mock.calls[0]![0] as Record<string, unknown>;
    expect(request["idempotencyKey"]).toBe(`cm_${PAYMENT_ID}_r1`);
    expect(request["providerOrderId"]).toBe(ORDER_ID);
    expect(request["amount"]).toBe(50_000);
    expect(request["refundId"]).toBe(REFUND_ID);
  });

  it("creates the refund row BEFORE calling the provider", async () => {
    const order: string[] = [];
    const supabase = fakeSupabase({
      organizer_request_refund: () => {
        order.push("reserve");
        return reservation();
      },
      organizer_record_refund_result: () => {
        order.push("record");
        return {};
      },
    });
    const refund = vi.fn(async () => {
      order.push("provider");
      return providerResult();
    });
    await executeRefund(supabase, input, {
      resolveExecutor: async () => ({ provider: "cashfree", refund }),
    });
    expect(order).toEqual(["reserve", "provider", "record"]);
  });
});

describe("E. provider outcomes are persisted, never invented", () => {
  it("records a success with the provider refund id", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation(),
      organizer_record_refund_result: {},
    });
    const result = await executeRefund(supabase, input, executor(providerResult()).deps);

    expect(result.status).toBe("succeeded");
    expect(result.providerRefundId).toBe("cf_refund_1");
    expect(supabase.calls[1]!.args).toMatchObject({
      _refund_id: REFUND_ID,
      _status: "succeeded",
      _provider_refund_id: "cf_refund_1",
      _provider_status: "SUCCESS",
    });
  });

  it("records a provider refusal as failed with a normalized code", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation(),
      organizer_record_refund_result: {},
    });
    const result = await executeRefund(
      supabase,
      input,
      executor(
        providerResult({
          outcome: "failed",
          providerRefundId: null,
          providerStatus: "FAILED",
          error: {
            code: "not_refundable",
            message: "Order is not refundable",
            providerCode: "order_not_refundable",
            httpStatus: 400,
            retryable: false,
          },
        }),
      ).deps,
    );

    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("PAYMENT_NOT_REFUNDABLE");
    expect(supabase.calls[1]!.args["_status"]).toBe("failed");
  });

  it("keeps an accepted-but-unsettled refund in flight", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation(),
      organizer_record_refund_result: {},
    });
    const result = await executeRefund(
      supabase,
      input,
      executor(providerResult({ outcome: "processing", providerStatus: "PENDING" })).deps,
    );
    expect(result.status).toBe("processing");
    expect(result.needsReconciliation).toBe(false);
  });
});

describe("F. an inconclusive answer is reconciled, never re-issued", () => {
  it("records a timeout as processing and flags reconciliation", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation(),
      organizer_record_refund_result: {},
    });
    const result = await executeRefund(
      supabase,
      input,
      executor(
        providerResult({
          outcome: "unknown",
          providerRefundId: null,
          providerStatus: null,
          error: {
            code: "provider_unavailable",
            message: "Cashfree did not answer in time",
            providerCode: null,
            httpStatus: null,
            retryable: true,
          },
        }),
      ).deps,
    );

    expect(result.status).toBe("processing");
    expect(result.needsReconciliation).toBe(true);
    expect(supabase.calls[1]!.args["_status"]).toBe("processing");
  });

  it("treats a thrown adapter error the same way", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation(),
      organizer_record_refund_result: {},
    });
    const result = await executeRefund(supabase, input, executor(new Error("socket hang up")).deps);
    expect(result.status).toBe("processing");
    expect(result.needsReconciliation).toBe(true);
    expect(result.error?.code).toBe("REFUND_PROVIDER_UNAVAILABLE");
  });

  it("never maps an unknown outcome onto failed", () => {
    expect(refundStatusForProviderOutcome("unknown")).toBe("processing");
    expect(refundStatusForProviderOutcome("succeeded")).toBe("succeeded");
    expect(refundStatusForProviderOutcome("failed")).toBe("failed");
    expect(refundStatusForProviderOutcome("processing")).toBe("processing");
    expect(requiresReconciliation("unknown")).toBe(true);
    expect(requiresReconciliation("failed")).toBe(false);
  });
});

describe("G. idempotency and double submission", () => {
  it("replays an existing refund without a second provider call", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation({
        created: false,
        status: "succeeded",
        provider_refund_id: "cf_refund_1",
      }),
    });
    const { executorFn, deps } = executor(providerResult());
    const result = await executeRefund(
      supabase,
      { ...input, idempotencyKey: `cm_${PAYMENT_ID}_r1` },
      deps,
    );

    expect(result.replayed).toBe(true);
    expect(result.status).toBe("succeeded");
    expect(executorFn).not.toHaveBeenCalled();
    expect(supabase.calls).toHaveLength(1);
  });

  it("the database returns the same refund for the same key and conflicts on mismatch", () => {
    expect(SQL).toContain("where provider_idempotency_key = btrim(_idempotency_key)");
    expect(SQL).toContain("raise exception 'REFUND_IDEMPOTENCY_CONFLICT'");
    expect(SQL).toContain("'created', false");
  });

  it("mints the deterministic domain key when the caller supplies none", () => {
    expect(SQL).toContain("'cm_' || _payment_id::text || '_r' || next_attempt::text");
    expect(SQL).toContain("coalesce(max(attempt), 0) + 1");
  });
});

describe("H. the refund never touches the payment or the registration", () => {
  it("the workflow issues only the two refund RPCs", async () => {
    const supabase = fakeSupabase({
      organizer_request_refund: reservation(),
      organizer_record_refund_result: {},
    });
    await executeRefund(supabase, input, executor(providerResult()).deps);
    expect(supabase.calls.map((c) => c.fn)).toEqual([
      "organizer_request_refund",
      "organizer_record_refund_result",
    ]);
  });

  it("the SQL never updates registration_payments or registrations", () => {
    expect(SQL).not.toContain("update public.registration_payments");
    expect(SQL).not.toContain("update public.registrations");
    expect(SQL).not.toContain("organizer_confirm_registration");
  });

  it("writes the audit trail into the existing payment events table", () => {
    expect(SQL).toContain("insert into public.registration_payment_events");
    for (const event of [
      "'refund_requested'",
      "'refund_processing'",
      "'refund_succeeded'",
      "'refund_failed'",
      "'refund_cancelled'",
    ]) {
      expect(SQL).toContain(event);
    }
    expect(SQL).toContain("'refund_id', refund.id");
  });
});

describe("I. result recording enforces the Phase 8.1 transition rules", () => {
  it("allows only legal targets and never reopens a terminal refund", () => {
    expect(SQL).toContain(
      "(refund.status = 'requested' and target in ('processing', 'succeeded', 'failed', 'cancelled'))",
    );
    expect(SQL).toContain("(refund.status = 'processing' and target in ('succeeded', 'failed'))");
    expect(SQL).toContain("raise exception 'REFUND_TRANSITION_INVALID'");
    expect(SQL).toContain(
      "select * into refund from public.registration_payment_refunds where id = _refund_id for update",
    );
  });

  it("stamps decided_at only on a terminal refund", () => {
    expect(SQL).toContain("decided_at = case when target in ('succeeded', 'failed', 'cancelled')");
  });

  it("surfaces a duplicate provider refund id as a conflict", () => {
    expect(SQL).toContain("exception when unique_violation then");
    expect(SQL).toContain("raise exception 'REFUND_PROVIDER_ID_CONFLICT'");
  });
});

describe("J. money crosses the persistence boundary exactly", () => {
  it("converts between paise and numeric(10,2) without float drift", () => {
    expect(toMinorUnits("500.00")).toBe(50_000);
    expect(toMinorUnits(123.45)).toBe(12_345);
    expect(toMinorUnits(null)).toBe(0);
    expect(toMajorUnits(12_345)).toBe(123.45);
    expect(toMajorUnits(1)).toBe(0.01);
  });

  it("maps provider error codes onto the workflow vocabulary", () => {
    expect(refundWorkflowCodeForProviderError("duplicate_refund")).toBe(
      "REFUND_IDEMPOTENCY_CONFLICT",
    );
    expect(refundWorkflowCodeForProviderError("provider_unavailable")).toBe(
      "REFUND_PROVIDER_UNAVAILABLE",
    );
    expect(refundWorkflowCodeForProviderError("amount_mismatch")).toBe(
      "REFUND_AMOUNT_EXCEEDS_REMAINING",
    );
  });
});
