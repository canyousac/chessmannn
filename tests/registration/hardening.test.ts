// Phase 2.6 — reports, analytics, duplicate resolution and spam guard.
// Each suite asserts delegation to the existing Phase 2.2 engines rather than
// re-deriving a rule, plus the presentation contracts the UI depends on.
import { describe, expect, it } from "vitest";

import {
  EMPTY_AGGREGATE,
  SubmissionThrottle,
  approvalRate,
  buildCapacityReport,
  buildDuplicateReport,
  buildRegistrationAnalytics,
  buildRegistrationReport,
  buildSummaryReport,
  buildTrendReport,
  duplicateMatchViews,
  duplicateResolutionOptions,
  evaluateSubmissionGuard,
  formatWidget,
  isPlausiblePublicToken,
  planDuplicateResolution,
  planMergeAnswers,
  registerChallengeVerifier,
  reportToCsv,
  submissionFingerprint,
  type RegistrationAggregate,
} from "@/lib/registration";

const AGGREGATE: RegistrationAggregate = {
  ...EMPTY_AGGREGATE,
  capacity: 100,
  waitlistEnabled: true,
  statusCounts: { pending: 10, approved: 60, waitlisted: 5, rejected: 4, withdrawn: 1 },
  sourceCounts: { public: 70, organizer: 5, import: 5 },
  duplicateCounts: { exact: 2, high: 3, medium: 1 },
  trend: [
    { date: "2026-03-01", submitted: 4, approved: 3 },
    { date: "2026-03-03", submitted: 9, approved: 6 },
  ],
  total: 80,
  reviewed: 65,
  deleted: 0,
};

describe("buildSummaryReport", () => {
  it("emits one line per known status with shares", () => {
    const report = buildSummaryReport(AGGREGATE);
    expect(report.lines).toHaveLength(8);
    const approved = report.lines.find((line) => line.status === "approved")!;
    expect(approved).toMatchObject({ count: 60, share: 0.75, label: "Approved" });
    expect(report.lines.find((line) => line.status === "cancelled")!.count).toBe(0);
  });

  it("never divides by zero", () => {
    const report = buildSummaryReport(EMPTY_AGGREGATE);
    expect(report.lines.every((line) => line.share === 0)).toBe(true);
  });
});

describe("buildCapacityReport", () => {
  it("takes its numbers from the capacity resolver", () => {
    const report = buildCapacityReport(AGGREGATE);
    // pending + approved hold seats; waitlisted do not.
    expect(report).toMatchObject({
      capacity: 100,
      consumed: 70,
      remaining: 30,
      waitlisted: 5,
      isFull: false,
      utilization: 0.7,
    });
    expect(report.reason).not.toBe("");
  });

  it("reports unlimited capacity as having no utilization", () => {
    const report = buildCapacityReport({ ...AGGREGATE, capacity: null });
    expect(report.isUnlimited).toBe(true);
    expect(report.utilization).toBeNull();
  });

  it("clamps utilization when oversold", () => {
    const report = buildCapacityReport({ ...AGGREGATE, capacity: 50 });
    expect(report.isFull).toBe(true);
    expect(report.utilization).toBe(1);
  });
});

describe("buildDuplicateReport", () => {
  it("counts flagged entries and the rate", () => {
    const report = buildDuplicateReport(AGGREGATE);
    expect(report.flagged).toBe(6);
    expect(report.rate).toBe(0.075);
    expect(report.byConfidence.map((item) => item.confidence)).toEqual([
      "exact",
      "high",
      "medium",
      "low",
    ]);
  });
});

describe("buildTrendReport", () => {
  it("fills missing days and finds the peak", () => {
    const report = buildTrendReport(AGGREGATE, { days: 5, today: "2026-03-05" });
    expect(report.points.map((point) => point.date)).toEqual([
      "2026-03-01",
      "2026-03-02",
      "2026-03-03",
      "2026-03-04",
      "2026-03-05",
    ]);
    expect(report.points[1]).toEqual({ date: "2026-03-02", submitted: 0, approved: 0 });
    expect(report.peak?.date).toBe("2026-03-03");
    expect(report.submittedTotal).toBe(13);
  });

  it("has no peak when nothing was submitted", () => {
    expect(buildTrendReport(EMPTY_AGGREGATE, { days: 3, today: "2026-03-05" }).peak).toBeNull();
  });
});

describe("reportToCsv", () => {
  const report = buildRegistrationReport(AGGREGATE, { days: 3, today: "2026-03-03" });

  it("exports every section deterministically", () => {
    for (const id of ["summary", "capacity", "duplicates", "trend", "sources"] as const) {
      const csv = reportToCsv(report, id);
      expect(csv.split(/\r?\n/).length).toBeGreaterThan(1);
      expect(reportToCsv(report, id)).toBe(csv);
    }
  });

  it("writes unlimited capacity as text, not a blank", () => {
    const unlimited = buildRegistrationReport({ ...AGGREGATE, capacity: null });
    expect(reportToCsv(unlimited, "capacity")).toContain("unlimited");
  });
});

describe("registration analytics", () => {
  it("scores approval over decided entries only", () => {
    // 60 approved vs 5 declined → 0.9231, pending/waitlisted excluded.
    expect(approvalRate(AGGREGATE)).toBeCloseTo(0.9231, 4);
    expect(approvalRate({ ...EMPTY_AGGREGATE, statusCounts: { pending: 3 }, total: 3 })).toBeNull();
  });

  it("produces the six dashboard widgets", () => {
    const analytics = buildRegistrationAnalytics(AGGREGATE, { days: 4, today: "2026-03-04" });
    expect(analytics.widgets.map((widget) => widget.id)).toEqual([
      "registrations_per_day",
      "approval_rate",
      "duplicate_rate",
      "capacity_utilization",
      "waitlist_size",
      "sources",
    ]);
    expect(analytics.perDay).toHaveLength(4);
    expect(analytics.sources.find((slice) => slice.source === "public")!.share).toBe(0.875);
  });

  it("formats values without a locale library", () => {
    const analytics = buildRegistrationAnalytics(AGGREGATE);
    const rate = analytics.widgets.find((widget) => widget.id === "approval_rate")!;
    expect(formatWidget(rate)).toBe("92%");
    expect(formatWidget({ ...rate, value: null })).toBe("—");
    const waitlist = analytics.widgets.find((widget) => widget.id === "waitlist_size")!;
    expect(formatWidget(waitlist)).toBe("5");
  });
});

describe("duplicate resolution", () => {
  it("offers only actions the status machine allows", () => {
    const pending = duplicateResolutionOptions("pending");
    expect(pending.filter((option) => option.available).map((option) => option.action)).toEqual([
      "approve_anyway",
      "reject_duplicate",
      "merge",
      "keep_both",
    ]);

    const cancelled = duplicateResolutionOptions("cancelled");
    expect(cancelled.filter((option) => option.available).map((option) => option.action)).toEqual([
      "keep_both",
    ]);
    expect(cancelled[0]!.unavailableReason).toBeTruthy();
  });

  it("requires a reason to reject and a target to merge", () => {
    expect(
      planDuplicateResolution({ action: "reject_duplicate", status: "pending" }),
    ).toMatchObject({ ok: false, error: "A reason is required." });
    expect(
      planDuplicateResolution({
        action: "reject_duplicate",
        status: "pending",
        note: " already entered ",
      }),
    ).toMatchObject({ ok: true, to: "rejected", note: "already entered" });

    expect(planDuplicateResolution({ action: "merge", status: "pending" }).ok).toBe(false);
    expect(
      planDuplicateResolution({ action: "merge", status: "pending", mergeInto: "reg-1" }),
    ).toMatchObject({ ok: true, to: "cancelled", mergeInto: "reg-1" });
  });

  it("refuses an action the status forbids", () => {
    const plan = planDuplicateResolution({ action: "approve_anyway", status: "withdrawn" });
    expect(plan.ok).toBe(false);
    expect(plan.error).toBeTruthy();
  });

  it("keeps both without moving the registration", () => {
    expect(planDuplicateResolution({ action: "keep_both", status: "approved" })).toMatchObject({
      ok: true,
      to: null,
    });
  });

  it("merges additively and reports conflicts", () => {
    const plan = planMergeAnswers(
      { full_name: "Anita Rao", email: "anita@example.com", rating: 1850 },
      { full_name: "Anita Rao", email: "", phone: "+91 90000 00000", rating: 1900 },
    );
    expect(plan.answers).toEqual({
      full_name: "Anita Rao",
      email: "anita@example.com",
      phone: "+91 90000 00000",
      rating: 1850,
    });
    expect(plan.filled).toEqual(["phone"]);
    expect(plan.conflicts).toEqual(["rating"]);
  });

  it("reads matched fields out of the stored report", () => {
    const views = duplicateMatchViews({
      decision: "warn",
      highestConfidence: "high",
      score: 0.82,
      matches: [
        {
          candidateId: "reg-1",
          score: 0.82,
          confidence: "high",
          reason: "Matches on name, date of birth",
        },
        { candidateId: "reg-2", score: 0.6, confidence: "medium", reason: "Similar entry" },
      ],
    });
    expect(views[0]!.matchedFields).toEqual(["name", "date of birth"]);
    expect(views[1]!.matchedFields).toEqual([]);
  });
});

describe("spam guard", () => {
  const identity = { token: "a".repeat(32), ip: "203.0.113.9", userAgent: "Mozilla/5.0" };

  it("rejects implausible tokens before any database work", () => {
    expect(isPlausiblePublicToken(identity.token)).toBe(true);
    expect(isPlausiblePublicToken("../../etc/passwd")).toBe(false);
    expect(isPlausiblePublicToken(null)).toBe(false);
  });

  it("fingerprints without using personal data", () => {
    const print = submissionFingerprint(identity);
    expect(print).toContain(identity.ip);
    expect(print).toBe(submissionFingerprint(identity));
    expect(print).not.toBe(submissionFingerprint({ ...identity, userAgent: "curl/8" }));
  });

  it("throttles a burst and reports the retry delay", async () => {
    const throttle = new SubmissionThrottle();
    const now = 1_000_000;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await evaluateSubmissionGuard(throttle, { identity, now })).allowed).toBe(true);
    }
    const blocked = await evaluateSubmissionGuard(throttle, { identity, now });
    expect(blocked).toMatchObject({ allowed: false, code: "rate_limited", tier: "burst" });
    expect(blocked.retryAfterMs).toBeGreaterThan(0);

    // A different client is unaffected.
    const other = { ...identity, ip: "198.51.100.7" };
    expect((await evaluateSubmissionGuard(throttle, { identity: other, now })).allowed).toBe(true);
  });

  it("catches the honeypot and a bad token", async () => {
    const throttle = new SubmissionThrottle();
    expect(await evaluateSubmissionGuard(throttle, { identity, honeypot: "bot" })).toMatchObject({
      allowed: false,
      code: "honeypot",
    });
    expect(
      await evaluateSubmissionGuard(throttle, { identity: { ...identity, token: "nope" } }),
    ).toMatchObject({ allowed: false, code: "invalid_token" });
  });

  it("passes through when no challenge verifier is registered", async () => {
    const throttle = new SubmissionThrottle();
    expect((await evaluateSubmissionGuard(throttle, { identity })).allowed).toBe(true);
  });

  it("consults a registered verifier through the hook", async () => {
    const throttle = new SubmissionThrottle();
    registerChallengeVerifier({ provider: "test", verify: async () => false });
    try {
      expect(await evaluateSubmissionGuard(throttle, { identity })).toMatchObject({
        allowed: false,
        code: "challenge_failed",
      });
      throttle.reset();
      expect(
        await evaluateSubmissionGuard(throttle, {
          identity,
          challenge: { provider: "test", token: "x" },
        }),
      ).toMatchObject({ allowed: false, code: "challenge_failed" });
    } finally {
      registerChallengeVerifier(null);
    }
  });
});
