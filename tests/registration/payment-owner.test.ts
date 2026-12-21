import { describe, expect, it } from "vitest";
import { resolvePaymentOwner } from "@/lib/registration/paymentOwner";
import { canCompletePayment } from "@/lib/registration/completePayment";
import { resolveStatusTimeline } from "@/lib/registration/statusTimeline";
import { resumePaymentPath } from "@/lib/registration/public-link";

const child = {
  token: "child",
  registerPath: "/event/x",
  paymentStatus: null,
  paymentMethod: null,
};
const parent = {
  token: "parent",
  registerPath: "/event/x",
  paymentStatus: null,
  paymentMethod: null,
};

function timeline(
  paymentRequired: boolean,
  paymentStatus: Parameters<typeof resolveStatusTimeline>[0]["paymentStatus"],
) {
  return resolveStatusTimeline({
    status: "pending",
    approvalMode: "auto",
    paymentRequired,
    paymentStatus,
    paymentMethod: "gateway",
    registrationNumber: null,
    submittedAtLabel: "now",
    entryNoun: "tournament",
  }).find((s) => s.key === "payment")!;
}

describe("tournament entry inherits parent event payment", () => {
  it("child without its own payment resolves the parent owner", () => {
    const o = resolvePaymentOwner(child, parent);
    expect(o.inherited).toBe(true);
    expect(o.token).toBe("parent");
  });
  it("standalone registration keeps its own payment", () => {
    expect(resolvePaymentOwner(child, null)).toMatchObject({ token: "child", inherited: false });
  });
  it("parent requires payment + none → payment required, not skipped", () => {
    const s = timeline(true, null);
    expect(s.tag).toBe("PAYMENT REQUIRED");
    expect(s.state).toBe("pending");
  });
  it("unpaid → Complete payment offered, linking to the parent's existing payment step", () => {
    const o = resolvePaymentOwner(child, parent);
    expect(
      canCompletePayment({
        registrationStatus: "pending",
        feeRequired: true,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
      }),
    ).toBe(true);
    expect(resumePaymentPath(o.registerPath, o.token)).toBe("/event/x?r=parent&step=payment");
  });
  it("paid parent → complete, no action", () => {
    const o = resolvePaymentOwner(child, {
      ...parent,
      paymentStatus: "approved",
      paymentMethod: "gateway",
    });
    expect(timeline(true, o.paymentStatus).tag).toBe("VERIFIED");
    expect(
      canCompletePayment({
        registrationStatus: "pending",
        feeRequired: true,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
      }),
    ).toBe(false);
  });
  it("failed gateway payment → retry offered", () => {
    expect(timeline(true, "rejected").tag).toBe("ACTION NEEDED");
    expect(
      canCompletePayment({
        registrationStatus: "pending",
        feeRequired: true,
        paymentStatus: "rejected",
        paymentMethod: "gateway",
      }),
    ).toBe(true);
  });
  it("pending gateway payment → pending state", () => {
    expect(timeline(true, "submitted").state).toBe("pending");
  });
  it("sibling entries share one payment owner token (single payment)", () => {
    const a = resolvePaymentOwner({ ...child, token: "a" }, parent);
    const b = resolvePaymentOwner({ ...child, token: "b" }, parent);
    expect(a.token).toBe(b.token);
  });
  it("genuinely free entry still shows skipped", () => {
    expect(timeline(false, null).tag).toBe("SKIPPED");
  });
});
