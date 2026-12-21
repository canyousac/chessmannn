// Phase 3.5 — organizer payment verification engine tests (ADR-0028 §6).
//
// Pure engine coverage: tabs, query normalization, decisions, bulk planning,
// timeline, audit and proof viewer maths. No Supabase, no React. Regression assertions keep the Phase 3.1 state machine
// the single authority on transitions.

import { describe, expect, it } from "vitest";

import {
  PAYMENT_DECISIONS,
  PROOF_MAX_ZOOM,
  PROOF_MIN_ZOOM,
  VERIFICATION_MAX_PAGE_SIZE,
  VERIFICATION_PAGE_SIZE,
  VERIFICATION_TABS,
  VERIFICATION_TAB_STATUSES,
  availableDecisions,
  buildAuditEntry,
  buildPaymentTimeline,
  clampProofZoom,
  decisionTargetStatus,
  evaluatePaymentDecision,
  eventLabel,
  hasActiveVerificationFilters,
  isPaymentDecision,
  isVerificationTab,
  nextRotation,
  normalizeVerificationQuery,
  planBulkDecision,
  tabForPaymentStatus,
  verificationSearchPattern,
} from "@/lib/payment";

describe("verification tabs", () => {
  it("exposes exactly the four organizer views", () => {
    expect(VERIFICATION_TABS).toEqual(["pending", "approved", "rejected", "needs_reupload"]);
  });

  it("maps every tab to at least one payment status", () => {
    for (const tab of VERIFICATION_TABS) {
      expect(VERIFICATION_TAB_STATUSES[tab].length).toBeGreaterThan(0);
    }
  });

  it("round-trips a status back to its tab", () => {
    expect(tabForPaymentStatus("approved")).toBe("approved");
    expect(tabForPaymentStatus("rejected")).toBe("rejected");
    expect(tabForPaymentStatus("pending_verification")).toBe("pending");
  });

  it("rejects unknown tabs", () => {
    expect(isVerificationTab("pending")).toBe(true);
    expect(isVerificationTab("everything")).toBe(false);
  });
});

describe("inbox query normalization", () => {
  it("defaults an empty query to the pending tab, page one and the default size", () => {
    const query = normalizeVerificationQuery();
    expect(query.tab).toBe("pending");
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(VERIFICATION_PAGE_SIZE);
    expect(query.sort).toBe("submitted_at");
    expect(query.direction).toBe("desc");
    expect(query.offset).toBe(0);
  });

  it("clamps hostile pagination input", () => {
    const query = normalizeVerificationQuery({ page: -20, pageSize: 100_000 });
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(VERIFICATION_MAX_PAGE_SIZE);
  });

  it("ignores sort columns outside the indexed set", () => {
    expect(normalizeVerificationQuery({ sort: "amount" }).sort).toBe("amount");
    expect(normalizeVerificationQuery({ sort: "drop table" }).sort).toBe("submitted_at");
  });

  it("drops unparseable dates", () => {
    expect(normalizeVerificationQuery({ submittedFrom: "not-a-date" }).submittedFrom).toBeNull();
    expect(normalizeVerificationQuery({ submittedFrom: "2026-01-01" }).submittedFrom).toBe(
      "2026-01-01",
    );
  });

  it("reports whether filters narrow the view", () => {
    expect(hasActiveVerificationFilters(normalizeVerificationQuery())).toBe(false);
    expect(hasActiveVerificationFilters(normalizeVerificationQuery({ q: "GPAY" }))).toBe(true);
  });

  it("strips pattern metacharacters from search terms", () => {
    expect(verificationSearchPattern("100%_(x)")).toBe("%100x%");
  });
});

describe("decisions", () => {
  it("exposes the three organizer decisions", () => {
    expect(PAYMENT_DECISIONS).toEqual(["approve", "reject", "request_reupload"]);
    expect(isPaymentDecision("approve")).toBe(true);
    expect(isPaymentDecision("auto_approve")).toBe(false);
  });

  it("maps decisions to state machine targets", () => {
    expect(decisionTargetStatus("approve")).toBe("approved");
    expect(decisionTargetStatus("reject")).toBe("rejected");
    expect(decisionTargetStatus("request_reupload")).toBe("submitted");
  });

  it("allows approval and rejection from pending verification", () => {
    expect(evaluatePaymentDecision("pending_verification", "approve").allowed).toBe(true);
    expect(evaluatePaymentDecision("pending_verification", "reject").allowed).toBe(true);
    expect(evaluatePaymentDecision("pending_verification", "request_reupload").allowed).toBe(true);
  });

  it("refuses any decision on an approved payment", () => {
    expect(availableDecisions("approved")).toEqual([]);
  });

  it("requires a reason for everything except approval", () => {
    expect(evaluatePaymentDecision("pending_verification", "approve").requiresNote).toBe(false);
    expect(evaluatePaymentDecision("pending_verification", "reject").requiresNote).toBe(true);
    expect(evaluatePaymentDecision("pending_verification", "request_reupload").requiresNote).toBe(
      true,
    );
  });
});

describe("bulk planning", () => {
  const candidates = [
    { id: "a", status: "pending_verification" as const },
    { id: "b", status: "approved" as const },
    { id: "c", status: "pending_verification" as const },
  ];

  it("keeps only selections the state machine allows", () => {
    const plan = planBulkDecision(candidates, "approve");
    expect(plan.eligible).toEqual(["a", "c"]);
    expect(plan.skipped.map((entry) => entry.id)).toEqual(["b"]);
  });

  it("explains every skipped row", () => {
    for (const skipped of planBulkDecision(candidates, "reject").skipped) {
      expect(skipped.reason.length).toBeGreaterThan(0);
    }
  });
});

describe("timeline", () => {
  const events = [
    {
      id: "2",
      event_type: "payment_approved",
      from_status: "pending_verification",
      to_status: "approved",
      actor_name: "Organizer",
      note: null,
      created_at: "2026-02-02T10:00:00.000Z",
    },
    {
      id: "1",
      event_type: "payment_submitted",
      from_status: null,
      to_status: "pending_verification",
      actor_name: null,
      note: null,
      created_at: "2026-02-01T10:00:00.000Z",
    },
  ];

  it("orders oldest first", () => {
    expect(buildPaymentTimeline(events).map((item) => item.id)).toEqual(["1", "2"]);
  });

  it("labels known and unknown event types", () => {
    expect(eventLabel("payment_submitted")).not.toBe("payment_submitted");
    expect(eventLabel("something_else")).toBe("Something else");
  });
});

describe("audit entries", () => {
  it("records reviewer, decision and both statuses", () => {
    const entry = buildAuditEntry({
      reviewer: "organizer@example.com",
      at: "2026-02-02T10:00:00.000Z",
      decision: "reject",
      note: "Screenshot unreadable",
      previousStatus: "pending_verification",
    });
    expect(entry).toEqual({
      reviewer: "organizer@example.com",
      at: "2026-02-02T10:00:00.000Z",
      decision: "reject",
      note: "Screenshot unreadable",
      previousStatus: "pending_verification",
      newStatus: "rejected",
    });
  });
});

describe("proof viewer maths", () => {
  it("clamps zoom to the supported range", () => {
    expect(clampProofZoom(0)).toBe(PROOF_MIN_ZOOM);
    expect(clampProofZoom(99)).toBe(PROOF_MAX_ZOOM);
    expect(clampProofZoom(Number.NaN)).toBe(1);
  });

  it("keeps rotation on right angles inside 0..359", () => {
    expect(nextRotation(0, 90)).toBe(90);
    expect(nextRotation(270, 90)).toBe(0);
    expect(nextRotation(0, -90)).toBe(270);
  });
});
