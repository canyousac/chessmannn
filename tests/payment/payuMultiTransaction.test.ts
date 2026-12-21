// Multiple PayU transactions (mihpayids) under one merchant reference, status
// mapping, and the stale-payment sweep. Evidence: the 2026-10-23 PayU report
// showed 3 mihpayids under one txnid, and verify_payment returned only the last.
import { describe, expect, it, vi } from "vitest";

import {
  buildPayuTxnId,
  classifyPayuStatus,
  generatePayuResponseHash,
  parsePayuCheckPaymentReply,
  payuOutcome,
  resolvePayuReference,
  type PayuVerifiedTxn,
} from "@/lib/payment/payu";
import {
  processPayuReturn,
  type ApplyArgs,
  type PayuReturnDeps,
} from "@/services/payment/payuReturn.server";
import {
  reconcilePayuAttempt,
  type PayuReconcileDeps,
} from "@/services/payment/payuReconcile.server";
import { sweepPayuPayments } from "@/services/payment/payuSweep.server";

const KEY = "merchKEY";
const SALT = "superSALTvalue";
const PAYMENT_ID = "0123456789abcdef0123456789abcdef";
const TXN = buildPayuTxnId(PAYMENT_ID, 1);
const TOKEN = "a".repeat(32);
const env = { PAYU_KEY: KEY, PAYU_SALT: SALT };

function txn(
  mihpayid: string,
  status: string,
  unmapped: string | null,
  amount = "350.00",
): PayuVerifiedTxn {
  return { mihpayid, status, unmappedstatus: unmapped, amount };
}
function verifyReply(t: PayuVerifiedTxn) {
  return {
    status: 1,
    transaction_details: {
      [TXN]: {
        txnid: TXN,
        status: t.status,
        unmappedstatus: t.unmappedstatus,
        amt: t.amount,
        mihpayid: t.mihpayid,
      },
    },
  };
}
function checkReply(t: PayuVerifiedTxn, txnid = TXN) {
  return {
    status: 1,
    transaction_details: {
      txnid,
      status: t.status,
      unmappedstatus: t.unmappedstatus,
      amt: t.amount,
      mihpayid: Number(t.mihpayid),
    },
  };
}
function body(mihpayid: string, status = "success", unmapped = "captured", amount = "350.00") {
  const f = {
    key: KEY,
    txnid: TXN,
    amount,
    productinfo: "Open",
    firstname: "A",
    email: "a@example.com",
    status,
    unmappedstatus: unmapped,
    mihpayid,
    udf1: "",
  };
  return { ...f, hash: generatePayuResponseHash(f, SALT) };
}

/** In-memory model of the settlement RPC: idempotent per event id, monotonic paid. */
function fakeDb() {
  const applied: ApplyArgs[] = [];
  const events = new Set<string>();
  const state = { status: "submitted", paidMih: null as string | null, confirmations: 0 };
  const apply = vi.fn(async (a: ApplyArgs) => {
    applied.push(a);
    if (events.has(a.eventId)) return { result: "duplicate" };
    events.add(a.eventId);
    if (state.status === "approved") {
      if (a.outcome === "paid" && a.providerPaymentId !== state.paidMih) {
        return { result: "duplicate_capture" };
      }
      return { result: a.outcome === "paid" ? "already_paid" : "stale_ignored" };
    }
    if (a.outcome === "paid") {
      state.status = "approved";
      state.paidMih = a.providerPaymentId;
      state.confirmations += 1;
      return { result: "paid", registration_confirmed: true };
    }
    if (a.outcome === "failed") {
      state.status = "rejected";
      return { result: "failed" };
    }
    return { result: "pending" };
  });
  return { applied, state, apply };
}

function returnDeps(
  latest: PayuVerifiedTxn,
  byMih: Record<string, PayuVerifiedTxn>,
  db = fakeDb(),
  over: Partial<PayuReturnDeps> = {},
) {
  const d: PayuReturnDeps = {
    env,
    loadPaymentByTxn: async (t) =>
      t === TXN
        ? ({
            id: PAYMENT_ID,
            registration_id: "reg-1",
            organization_id: "org-1",
            provider: "payu",
            amount: "350.00",
            currency: "INR",
            status: "submitted",
            attempt_count: 1,
            provider_order_id: TXN,
          } as never)
        : null,
    loadPublicToken: async () => TOKEN,
    verifyPayment: vi.fn(async () => verifyReply(latest)),
    checkPayment: vi.fn(async (_c, mih: string) => {
      const t = byMih[mih];
      if (!t) throw new Error("timeout");
      return checkReply(t);
    }),
    recordTransaction: vi.fn(async () => {}),
    apply: db.apply,
    ...over,
  };
  return { d, db };
}

describe("PayU status mapping", () => {
  it.each([
    ["success", "captured", "success", "paid"],
    ["success", "", "success", "paid"],
    ["failure", "failed", "failure", "failed"],
    ["failure", "bounced", "bounced", "failed"],
    ["failure", "dropped", "dropped", "failed"],
    ["failure", "userCancelled", "cancelled", "failed"],
    ["", "bounced", "bounced", "failed"],
    ["pending", "pending", "pending", "pending"],
    ["pending", "bounced", "pending", "pending"],
    ["success", "auth", "pending", "pending"],
    ["in progress", null, "pending", "pending"],
    ["weird", "weird", "unknown", "pending"],
    ["success", "auto refund", "unknown", "pending"],
  ])("%s / %s -> %s (%s)", (status, unmapped, state, outcome) => {
    expect(classifyPayuStatus(status, unmapped)).toBe(state);
    expect(payuOutcome(status, unmapped)).toBe(outcome);
  });

  it("the real stale reference (failure/bounced) is a final failure", () => {
    expect(payuOutcome("failure", "bounced")).toBe("failed");
  });
});

describe("check_payment parsing", () => {
  it("accepts a numeric mihpayid for the same reference", () => {
    const t = txn("31452547839", "failure", "bounced");
    expect(parsePayuCheckPaymentReply(checkReply(t), "31452547839", TXN)?.unmappedstatus).toBe(
      "bounced",
    );
  });
  it("rejects a record belonging to another reference", () => {
    const t = txn("1", "success", "captured");
    expect(parsePayuCheckPaymentReply(checkReply(t, "CMotherA1"), "1", TXN)).toBeNull();
  });
});

describe("resolvePayuReference", () => {
  it("failure followed by success -> paid with the success", () => {
    const r = resolvePayuReference(
      [txn("1", "failure", "failed"), txn("2", "success", "captured")],
      "350",
    );
    expect(r.outcome).toBe("paid");
    expect(r.primary?.mihpayid).toBe("2");
  });
  it("success followed by failure -> still paid", () => {
    const r = resolvePayuReference(
      [txn("1", "success", "captured"), txn("2", "failure", "failed")],
      "350",
    );
    expect(r.outcome).toBe("paid");
    expect(r.primary?.mihpayid).toBe("1");
  });
  it("two successes -> one paid, one for refund review", () => {
    const r = resolvePayuReference(
      [txn("1", "success", "captured"), txn("2", "success", "captured")],
      "350",
    );
    expect(r.extraSuccesses.map((t) => t.mihpayid)).toEqual(["2"]);
  });
  it("failure plus pending -> pending, never failed", () => {
    const r = resolvePayuReference(
      [txn("1", "failure", "failed"), txn("2", "pending", "pending")],
      "350",
    );
    expect(r.outcome).toBe("pending");
  });
  it("all final failures -> failed", () => {
    const r = resolvePayuReference(
      [
        txn("1", "failure", "failed"),
        txn("2", "failure", "bounced"),
        txn("3", "failure", "dropped"),
      ],
      "350",
    );
    expect(r.outcome).toBe("failed");
  });
  it("a success with the wrong amount is not paid", () => {
    const r = resolvePayuReference([txn("1", "success", "captured", "10.00")], "350");
    expect(r.outcome).toBe("pending");
    expect(r.amountMismatches).toHaveLength(1);
  });
  it("no evidence -> pending", () => {
    expect(resolvePayuReference([], "350").outcome).toBe("pending");
  });
});

describe("PayU return with several transactions under one reference", () => {
  it("a success hidden behind a later failure is not lost", async () => {
    const success = txn("100", "success", "captured");
    const latestFail = txn("101", "failure", "failed");
    const { d, db } = returnDeps(latestFail, { "100": success });
    const r = await processPayuReturn(body("100"), TOKEN, d);
    expect(r.result).toBe("paid");
    expect(db.state.paidMih).toBe("100");
    expect(d.checkPayment).toHaveBeenCalledTimes(1);
  });

  it("a failure callback for an older mihpayid never fails a paid latest", async () => {
    const { d, db } = returnDeps(txn("101", "success", "captured"), {
      "100": txn("100", "failure", "failed"),
    });
    const r = await processPayuReturn(body("100", "failure", "failed"), TOKEN, d);
    expect(r.result).toBe("paid");
    expect(db.state.status).toBe("approved");
  });

  it("success then delayed failure callback keeps the payment paid", async () => {
    const db = fakeDb();
    const success = txn("100", "success", "captured");
    const first = returnDeps(success, {}, db);
    expect((await processPayuReturn(body("100"), TOKEN, first.d)).result).toBe("paid");
    const later = returnDeps(txn("101", "failure", "failed"), { "100": success }, db);
    await processPayuReturn(body("101", "failure", "failed"), TOKEN, later.d);
    expect(db.state.status).toBe("approved");
    expect(db.state.confirmations).toBe(1);
  });

  it("two verified successes: one confirmation, second flagged duplicate_capture", async () => {
    const db = fakeDb();
    const { d } = returnDeps(
      txn("101", "success", "captured"),
      {
        "100": txn("100", "success", "captured"),
      },
      db,
    );
    const logs: Record<string, unknown>[] = [];
    d.log = (e, data) => {
      if (e === "applied") logs.push(data);
    };
    const r = await processPayuReturn(body("100"), TOKEN, d);
    expect(r.result).toBe("paid");
    expect(db.state.confirmations).toBe(1);
    expect(logs[0]?.["duplicateCaptures"]).toBe(1);
  });

  it("callback transaction unverifiable and latest failed -> pending, not failed", async () => {
    const { d, db } = returnDeps(txn("101", "failure", "failed"), {});
    const r = await processPayuReturn(body("100"), TOKEN, d);
    expect(r.result).toBe("verify_disagreement");
    expect(db.state.status).toBe("submitted");
  });

  it("duplicate callbacks collapse to one confirmation", async () => {
    const db = fakeDb();
    const { d } = returnDeps(txn("100", "success", "captured"), {}, db);
    await processPayuReturn(body("100"), TOKEN, d);
    const again = await processPayuReturn(body("100"), TOKEN, d);
    expect(again.result).toBe("duplicate");
    expect(db.state.confirmations).toBe(1);
  });

  it("concurrent callbacks for the same transaction confirm once", async () => {
    const db = fakeDb();
    const { d } = returnDeps(txn("100", "success", "captured"), {}, db);
    await Promise.all([1, 2, 3].map(() => processPayuReturn(body("100"), TOKEN, d)));
    expect(db.state.confirmations).toBe(1);
  });

  it("records each verified transaction with its state", async () => {
    const { d } = returnDeps(txn("101", "failure", "bounced"), {
      "100": txn("100", "failure", "failed"),
    });
    await processPayuReturn(body("100", "failure", "failed"), TOKEN, d);
    const calls = (d.recordTransaction as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(calls.map((c) => [c.mihpayid, c.state]).sort()).toEqual([
      ["100", "failure"],
      ["101", "bounced"],
    ]);
  });

  it("amount mismatch on every record rejects without paying", async () => {
    const { d, db } = returnDeps(txn("100", "success", "captured", "10.00"), {});
    const r = await processPayuReturn(body("100", "success", "captured", "350.00"), TOKEN, d);
    expect(r.result).toBe("amount_mismatch");
    expect(db.state.status).toBe("submitted");
  });

  it("currency sent to settlement is INR", async () => {
    const { d, db } = returnDeps(txn("100", "success", "captured"), {});
    await processPayuReturn(body("100"), TOKEN, d);
    expect(db.applied[0]?.amount).toBe("350.00");
  });
});

function reconcileDeps(
  latest: PayuVerifiedTxn | "timeout",
  byMih: Record<string, PayuVerifiedTxn | "timeout">,
  known: string[],
  db = fakeDb(),
): { d: PayuReconcileDeps; db: ReturnType<typeof fakeDb> } {
  return {
    db,
    d: {
      env,
      verifyPayment: vi.fn(async () => {
        if (latest === "timeout") throw new Error("timeout");
        return verifyReply(latest);
      }),
      checkPayment: vi.fn(async (_c, mih: string) => {
        const t = byMih[mih];
        if (!t || t === "timeout") throw new Error("timeout");
        return checkReply(t);
      }),
      listKnownTransactions: vi.fn(async () => known),
      recordTransaction: vi.fn(async () => {}),
      apply: db.apply,
      closeAttempt: vi.fn(async () => "refused" as const),
    },
  };
}

const REF = { paymentId: PAYMENT_ID, attemptId: "att-1", txnid: TXN, amount: "350.00" };

describe("PayU status check (reconcile)", () => {
  it("bounced latest with no other transactions closes as failed (the stale case)", async () => {
    const { d, db } = reconcileDeps(txn("31452547839", "failure", "bounced"), {}, []);
    expect(await reconcilePayuAttempt(REF, d)).toBe("failed");
    expect(db.applied[0]?.failureReason).toBe("Payment timed out at PayU");
  });

  it.each([
    ["dropped", "Payment was abandoned at PayU"],
    ["userCancelled", "Payment was cancelled at PayU"],
  ])("%s closes as failed", async (unmapped, reason) => {
    const { d, db } = reconcileDeps(txn("1", "failure", unmapped), {}, []);
    expect(await reconcilePayuAttempt(REF, d)).toBe("failed");
    expect(db.applied[0]?.failureReason).toBe(reason);
  });

  it("finds an earlier success through check_payment", async () => {
    const { d, db } = reconcileDeps(
      txn("3", "failure", "failed"),
      {
        "1": txn("1", "failure", "failed"),
        "2": txn("2", "success", "captured"),
      },
      ["1", "2", "3"],
    );
    expect(await reconcilePayuAttempt(REF, d)).toBe("paid");
    expect(db.state.paidMih).toBe("2");
  });

  it("does not fail while another known transaction is unverifiable", async () => {
    const { d, db } = reconcileDeps(txn("3", "failure", "failed"), { "1": "timeout" }, ["1", "3"]);
    expect(await reconcilePayuAttempt(REF, d)).toBe("pending");
    expect(db.applied).toHaveLength(0);
  });

  it("pending and unknown statuses stay pending", async () => {
    for (const t of [txn("1", "pending", "pending"), txn("1", "weird", null)]) {
      const { d, db } = reconcileDeps(t, {}, []);
      expect(await reconcilePayuAttempt(REF, d)).toBe("pending");
      expect(db.applied).toHaveLength(0);
    }
  });

  it("PayU unavailable stays unavailable and changes nothing", async () => {
    const { d, db } = reconcileDeps("timeout", {}, []);
    expect(await reconcilePayuAttempt(REF, d)).toBe("unavailable");
    expect(db.applied).toHaveLength(0);
  });

  it("two successes under one reference: paid once, second flagged", async () => {
    const { d, db } = reconcileDeps(
      txn("2", "success", "captured"),
      {
        "1": txn("1", "success", "captured"),
      },
      ["1"],
    );
    expect(await reconcilePayuAttempt(REF, d)).toBe("paid");
    expect(db.state.confirmations).toBe(1);
    const results = await Promise.all(db.apply.mock.results.map((r) => r.value));
    expect(results.map((r) => r.result)).toContain("duplicate_capture");
  });

  it("concurrent status checks settle once", async () => {
    const db = fakeDb();
    const { d } = reconcileDeps(txn("1", "success", "captured"), {}, [], db);
    await Promise.all([1, 2, 3].map(() => reconcilePayuAttempt(REF, d)));
    expect(db.state.confirmations).toBe(1);
  });

  it("amount differs from the locked attempt amount -> pending", async () => {
    const { d, db } = reconcileDeps(txn("1", "success", "captured", "400.00"), {}, []);
    expect(await reconcilePayuAttempt(REF, d)).toBe("pending");
    expect(db.applied).toHaveLength(0);
  });
});

describe("PayU stale-payment sweep", () => {
  it("checks only payments quiet for 15+ minutes and counts outcomes", async () => {
    const now = new Date("2026-10-23T16:00:00Z");
    const listCandidates = vi.fn(async () => [
      { paymentId: "p1", txnid: "CMa1", amount: 350, attemptId: null },
      { paymentId: "p2", txnid: "CMb1", amount: 350, attemptId: "a2" },
    ]);
    const reconcile = vi
      .fn()
      .mockResolvedValueOnce("failed")
      .mockRejectedValueOnce(new Error("boom"));
    const s = await sweepPayuPayments({ listCandidates, reconcile, now: () => now });
    expect(listCandidates.mock.calls[0]?.[0]).toEqual(new Date("2026-10-23T15:45:00Z"));
    expect(s).toMatchObject({ checked: 2, failed: 1, error: 1 });
  });
});
