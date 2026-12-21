// Phase 7.5 — organizer inbox classification.
//
// Locks the (method, status) -> bucket rule, the manual behaviour it must not
// change, and the two invariants: a gateway payment is never "Needs re-upload"
// and never sits in the manual verification queue.

import { describe, expect, it } from "vitest";

import { applyOrganizerInboxScope } from "@/services/payment/paymentInboxScope";

import {
  ORGANIZER_INBOX_BUCKETS,
  ORGANIZER_INBOX_VIEWS,
  ORGANIZER_INBOX_VIEW_LABELS,
  ORGANIZER_METHOD_FILTERS,
  countOrganizerInboxBuckets,
  isOrganizerInboxView,
  isOrganizerMethodFilter,
  organizerInboxViewIncludes,
  organizerMethodFilterIncludes,
  organizerPaymentInboxBucket,
  resolveOrganizerInboxScope,
  resolveOrganizerInboxView,
  type OrganizerInboxFacts,
  type OrganizerInboxView,
  type OrganizerMethodFilter,
  type PaymentStatus,
} from "@/lib/payment";

const manual = (status: PaymentStatus): OrganizerInboxFacts => ({ status, method: "upi_manual" });
const legacy = (status: PaymentStatus): OrganizerInboxFacts => ({ status, method: null });
const gateway = (status: PaymentStatus): OrganizerInboxFacts => ({
  status,
  method: "gateway",
  provider: "cashfree",
});

describe("organizerPaymentInboxBucket — manual UPI/QR (unchanged behaviour)", () => {
  it("puts pending_verification in the manual verification queue", () => {
    expect(organizerPaymentInboxBucket(manual("pending_verification"))).toBe("manual_verification");
  });

  it("treats submitted as needs re-upload", () => {
    expect(organizerPaymentInboxBucket(manual("submitted"))).toBe("needs_reupload");
  });

  it("maps approved to paid and rejected to failed", () => {
    expect(organizerPaymentInboxBucket(manual("approved"))).toBe("paid");
    expect(organizerPaymentInboxBucket(manual("rejected"))).toBe("failed");
  });

  it("treats a null method (pre-gateway rows) as manual", () => {
    expect(organizerPaymentInboxBucket(legacy("submitted"))).toBe("needs_reupload");
    expect(organizerPaymentInboxBucket(legacy("pending_verification"))).toBe("manual_verification");
  });
});

describe("organizerPaymentInboxBucket — gateway (Cashfree)", () => {
  it("treats submitted as awaiting payment, not needs re-upload", () => {
    expect(organizerPaymentInboxBucket(gateway("submitted"))).toBe("awaiting_payment");
  });

  it("treats pending_verification as awaiting payment, not manual verification", () => {
    expect(organizerPaymentInboxBucket(gateway("pending_verification"))).toBe("awaiting_payment");
  });

  it("maps approved to paid and rejected to failed", () => {
    expect(organizerPaymentInboxBucket(gateway("approved"))).toBe("paid");
    expect(organizerPaymentInboxBucket(gateway("rejected"))).toBe("failed");
  });

  it("never lands in a manual bucket for any status", () => {
    const statuses: PaymentStatus[] = ["submitted", "pending_verification", "approved", "rejected"];
    for (const status of statuses) {
      const bucket = organizerPaymentInboxBucket(gateway(status));
      expect(bucket).not.toBe("needs_reupload");
      expect(bucket).not.toBe("manual_verification");
    }
  });
});

describe("views, filters and counts", () => {
  const rows: OrganizerInboxFacts[] = [
    manual("pending_verification"),
    manual("submitted"),
    manual("approved"),
    gateway("submitted"),
    gateway("pending_verification"),
    gateway("approved"),
    gateway("rejected"),
  ];

  it("counts every row exactly once, and 'all' equals the row count", () => {
    const counts = countOrganizerInboxBuckets(rows);
    expect(counts.all).toBe(rows.length);
    const summed = ORGANIZER_INBOX_BUCKETS.reduce((total, bucket) => total + counts[bucket], 0);
    expect(summed).toBe(rows.length);
  });

  it("counts agree with the rows each view shows", () => {
    const counts = countOrganizerInboxBuckets(rows);
    for (const view of ORGANIZER_INBOX_VIEWS) {
      const matching = rows.filter((row) => organizerInboxViewIncludes(view, row)).length;
      expect(counts[view]).toBe(matching);
    }
  });

  it("keeps gateway rows out of the manual views", () => {
    const counts = countOrganizerInboxBuckets(rows);
    expect(counts.manual_verification).toBe(1);
    expect(counts.needs_reupload).toBe(1);
    expect(counts.awaiting_payment).toBe(2);
    expect(counts.paid).toBe(2);
    expect(counts.failed).toBe(1);
  });

  it("labels every view", () => {
    for (const view of ORGANIZER_INBOX_VIEWS) {
      expect(ORGANIZER_INBOX_VIEW_LABELS[view].length).toBeGreaterThan(0);
    }
  });

  it("filters by method", () => {
    expect(organizerMethodFilterIncludes("manual", manual("submitted"))).toBe(true);
    expect(organizerMethodFilterIncludes("manual", gateway("submitted"))).toBe(false);
    expect(organizerMethodFilterIncludes("cashfree", gateway("submitted"))).toBe(true);
    expect(organizerMethodFilterIncludes("cashfree", manual("submitted"))).toBe(false);
    for (const row of rows) {
      expect(organizerMethodFilterIncludes("all", row)).toBe(true);
    }
  });

  it("validates view and method filter inputs", () => {
    expect(isOrganizerInboxView("awaiting_payment")).toBe(true);
    expect(isOrganizerInboxView("pending")).toBe(false);
    for (const filter of ORGANIZER_METHOD_FILTERS) {
      expect(isOrganizerMethodFilter(filter)).toBe(true);
    }
    expect(isOrganizerMethodFilter("gateway")).toBe(false);
  });
});

describe("resolveOrganizerInboxScope", () => {
  it("scopes manual views to manual methods", () => {
    expect(resolveOrganizerInboxScope("manual_verification")).toMatchObject({
      statuses: ["pending_verification"],
      methodScope: "manual",
      provider: null,
    });
    expect(resolveOrganizerInboxScope("needs_reupload").methodScope).toBe("manual");
  });

  it("scopes awaiting payment to gateway rows only", () => {
    const scope = resolveOrganizerInboxScope("awaiting_payment");
    expect(scope.methodScope).toBe("gateway");
    expect(scope.statuses).toEqual(["submitted", "pending_verification"]);
  });

  it("leaves paid and failed method-agnostic", () => {
    expect(resolveOrganizerInboxScope("paid").methodScope).toBe("any");
    expect(resolveOrganizerInboxScope("failed").methodScope).toBe("any");
  });

  it("applies the Cashfree filter as a provider restriction", () => {
    const scope = resolveOrganizerInboxScope("paid", "cashfree");
    expect(scope.methodScope).toBe("gateway");
    expect(scope.provider).toBe("cashfree");
  });

  it("returns an impossible scope for contradictory combinations", () => {
    expect(resolveOrganizerInboxScope("needs_reupload", "cashfree").methodScope).toBe("none");
    expect(resolveOrganizerInboxScope("awaiting_payment", "manual").methodScope).toBe("none");
  });

  it("keeps the all view unfiltered", () => {
    const scope = resolveOrganizerInboxScope("all");
    expect(scope.statuses).toBeNull();
    expect(scope.methodScope).toBe("any");
  });
});

describe("resolveOrganizerInboxView", () => {
  it("prefers an explicit view", () => {
    expect(resolveOrganizerInboxView({ view: "paid", tab: "pending" })).toBe("paid");
  });

  it("maps the legacy status tabs", () => {
    expect(resolveOrganizerInboxView({ tab: "pending" })).toBe("manual_verification");
    expect(resolveOrganizerInboxView({ tab: "approved" })).toBe("paid");
    expect(resolveOrganizerInboxView({ tab: "rejected" })).toBe("failed");
    expect(resolveOrganizerInboxView({ tab: "needs_reupload" })).toBe("needs_reupload");
  });

  it("falls back to the all view", () => {
    expect(resolveOrganizerInboxView({})).toBe("all");
    expect(resolveOrganizerInboxView({ view: "nope", tab: "nope" })).toBe("all");
  });
});

// Phase 7.5.1 — the impossible ("none") scope must stay a *valid* database
// filter. A sentinel literal such as `method.eq.__none__` is rejected by
// Postgres (22P02, invalid input value for enum payment_method) and used to
// fail the whole inbox load whenever a method filter was active.
describe("applyOrganizerInboxScope — impossible scope stays a valid filter", () => {
  const VALID_METHODS = ["upi_qr", "bank_transfer", "upi_intent", "gateway"];

  function recordingBuilder() {
    const calls: { op: string; args: unknown[] }[] = [];
    const builder: Record<string, (...args: unknown[]) => unknown> = {};
    for (const op of ["in", "or", "eq", "is"]) {
      builder[op] = (...args: unknown[]) => {
        calls.push({ op, args });
        return builder;
      };
    }
    return { builder, calls };
  }

  const impossible: [OrganizerInboxView, OrganizerMethodFilter][] = [
    ["awaiting_payment", "manual"],
    ["manual_verification", "cashfree"],
    ["needs_reupload", "cashfree"],
  ];

  it.each(impossible)("%s + %s never filters on an invalid enum literal", (view, filter) => {
    const scope = resolveOrganizerInboxScope(view, filter);
    expect(scope.methodScope).toBe("none");
    const { builder, calls } = recordingBuilder();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    applyOrganizerInboxScope(builder as any, scope);
    for (const call of calls) {
      if (call.op !== "eq" || call.args[0] !== "method") continue;
      expect(VALID_METHODS).toContain(call.args[1]);
    }
    expect(calls.some((c) => c.op === "is" && c.args[0] === "method" && c.args[1] === null)).toBe(
      true,
    );
  });
});
