// Mobile public status page — timeline derivation.
//
// Asserts the four workflow steps reflect real registration facts: free vs paid
// payment, auto vs manual approval, and registration-number issuance.

import { describe, expect, it } from "vitest";

import { resolveStatusTimeline, type StatusTimelineInput } from "@/lib/registration/statusTimeline";

const base: StatusTimelineInput = {
  status: "pending",
  approvalMode: "manual",
  paymentRequired: false,
  paymentStatus: null,
  paymentMethod: null,
  registrationNumber: null,
  submittedAtLabel: "12 Mar 2026, 10:00",
  entryNoun: "tournament",
};

const byKey = (input: StatusTimelineInput) =>
  Object.fromEntries(resolveStatusTimeline(input).map((step) => [step.key, step]));

describe("mobile status timeline", () => {
  it("always completes intake and skips payment for a free registration", () => {
    const steps = byKey(base);
    expect(steps["submitted"]!.state).toBe("done");
    expect(steps["submitted"]!.sub).toBe("12 Mar 2026, 10:00");
    expect(steps["payment"]!.state).toBe("skipped");
    expect(steps["payment"]!.tag).toBe("SKIPPED");
  });

  it("tracks the real payment state for a paid registration", () => {
    expect(byKey({ ...base, paymentRequired: true })["payment"]!.state).toBe("pending");
    expect(
      byKey({ ...base, paymentRequired: true, paymentStatus: "approved" })["payment"]!.state,
    ).toBe("done");
    expect(
      byKey({ ...base, paymentRequired: true, paymentStatus: "rejected" })["payment"]!.tag,
    ).toBe("ACTION NEEDED");
  });

  it("keeps a skipped paid registration payable with the real amount", () => {
    const step = byKey({ ...base, paymentRequired: true, paymentAmountLabel: "₹300" })["payment"]!;
    expect(step.state).toBe("pending");
    expect(step.tag).toBe("PAYMENT REQUIRED");
    expect(step.sub).toBe("Payment of ₹300 is still required");
  });

  it("hides organizer confirmation entirely when approval is not required", () => {
    // Auto approval → confirmation step is omitted; timeline goes Payment → Number.
    const autoSteps = resolveStatusTimeline({ ...base, approvalMode: "auto" });
    expect(autoSteps.find((s) => s.key === "confirmation")).toBeUndefined();
    expect(autoSteps.map((s) => s.key)).toEqual(["submitted", "payment", "number"]);

    // Manual approval keeps the confirmation step with its pending/reviewing state.
    expect(byKey(base)["confirmation"]!.state).toBe("pending");
    expect(byKey({ ...base, status: "approved" })["confirmation"]!.state).toBe("done");
  });

  it("shows the registration number only once it is issued", () => {
    expect(byKey(base)["number"]!.state).toBe("pending");
    const issued = byKey({ ...base, registrationNumber: "REG-0042" })["number"]!;
    expect(issued.state).toBe("done");
    expect(issued.sub).toBe("REG-0042");
  });

  it("uses event wording for event-level registrations", () => {
    const steps = byKey({ ...base, entryNoun: "event" });
    expect(steps["payment"]!.sub).toContain("event");
  });

  it("omits confirmation for auto-approved event registrations too", () => {
    const steps = resolveStatusTimeline({ ...base, entryNoun: "event", approvalMode: "auto" });
    expect(steps.find((s) => s.key === "confirmation")).toBeUndefined();
  });
});
