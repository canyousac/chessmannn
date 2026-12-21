// Phase 4 — the registration confirmation engine (ADR-0031).
//
// The engine owns no state. These tests assert the two properties Phase 4
// depends on: the verdict is derived correctly from registration + payment
// facts, and manual / auto forms are untouched by its existence.

import { describe, expect, it } from "vitest";

import {
  CONFIRMATION_STATE_LABELS,
  READINESS_WEIGHTS_FREE,
  READINESS_WEIGHTS_PAID,
  formatRegistrationNumber,
  resolveConfirmation,
  resolveCapacity,
  type ConfirmationInput,
} from "@/lib/registration";

const onPayment: ConfirmationInput["form"] = { approvalMode: "on_payment" };

function verdict(patch: Partial<ConfirmationInput>) {
  return resolveConfirmation({
    registration: { status: "payment_pending" },
    form: onPayment,
    ...patch,
  } as ConfirmationInput);
}

describe("resolveConfirmation — states", () => {
  it("is not applicable to manual or auto forms", () => {
    for (const approvalMode of ["manual", "auto"] as const) {
      const result = resolveConfirmation({
        registration: { status: "pending" },
        form: { approvalMode },
      });
      expect(result.state).toBe("not_applicable");
      expect(result.canConfirm).toBe(false);
      expect(result.paymentRequired).toBe(false);
      expect(result.proposedTransition).toBeNull();
      expect(result.nextAction.code).toBe("none");
    }
  });

  it("awaits payment when no payment fact exists", () => {
    const result = verdict({ payment: null });
    expect(result.state).toBe("awaiting_payment");
    expect(result.nextAction.code).toBe("await_payment_submission");
    expect(result.nextAction.owner).toBe("payment");
    expect(result.blockers.map((b) => b.code)).toContain("payment_missing");
  });

  it("awaits proof when a payment exists without a screenshot", () => {
    const result = verdict({ payment: { status: "submitted", hasProof: false } });
    expect(result.state).toBe("awaiting_payment");
    expect(result.nextAction.code).toBe("await_payment_proof");
  });

  it("awaits verification once proof is attached", () => {
    const result = verdict({ payment: { status: "pending_verification", hasProof: true } });
    expect(result.state).toBe("awaiting_verification");
    expect(result.nextAction.code).toBe("verify_payment");
    expect(result.canConfirm).toBe(false);
  });

  it("becomes ready — but not confirmed — once payment is approved", () => {
    const result = verdict({ payment: { status: "approved", hasProof: true } });
    expect(result.state).toBe("ready");
    expect(result.canConfirm).toBe(true);
    expect(result.proposedTransition).toEqual({ from: "payment_pending", to: "approved" });
    expect(result.nextAction.code).toBe("confirm_registration");
    expect(result.nextAction.owner).toBe("organizer");
  });

  it("reports confirmed once the registration is approved or checked in", () => {
    for (const status of ["approved", "checked_in"] as const) {
      const result = verdict({
        registration: { status },
        payment: { status: "approved", hasProof: true },
      });
      expect(result.state).toBe("confirmed");
      expect(result.canConfirm).toBe(false);
      expect(result.readinessScore).toBe(100);
      expect(result.nextAction.code).toBe("none");
    }
  });
});

describe("resolveConfirmation — blockers stay with their owning module", () => {
  it("blocks on a rejected payment and points at the payment module", () => {
    const result = verdict({ payment: { status: "rejected", hasProof: true } });
    expect(result.state).toBe("blocked");
    expect(result.nextAction.code).toBe("resolve_payment_rejection");
    expect(result.blockers.find((b) => b.code === "payment_rejected")?.owner).toBe("payment");
  });

  it("blocks on an unresolved duplicate and points at registration", () => {
    const result = verdict({
      registration: { status: "payment_pending", duplicateUnresolved: true },
      payment: { status: "approved", hasProof: true },
    });
    expect(result.state).toBe("blocked");
    expect(result.canConfirm).toBe(false);
    expect(result.nextAction.code).toBe("resolve_duplicate");
    expect(result.blockers.find((b) => b.code === "duplicate_unresolved")?.owner).toBe(
      "registration",
    );
  });

  it("blocks when the tournament is full and never oversells", () => {
    const capacity = resolveCapacity({ capacity: 2, approved: 2, pending: 0 });
    const result = verdict({ payment: { status: "approved", hasProof: true }, capacity });
    expect(capacity.isFull).toBe(true);
    expect(result.state).toBe("blocked");
    expect(result.nextAction.code).toBe("free_capacity");
    expect(result.blockers.find((b) => b.code === "capacity_full")?.owner).toBe("capacity");
  });

  it("does not block when seats remain", () => {
    const capacity = resolveCapacity({ capacity: 8, approved: 2, pending: 1 });
    const result = verdict({ payment: { status: "approved", hasProof: true }, capacity });
    expect(result.state).toBe("ready");
    expect(result.blockers).toHaveLength(0);
  });

  it("blocks terminal and rejected registrations", () => {
    for (const status of ["withdrawn", "cancelled"] as const) {
      const result = verdict({
        registration: { status },
        payment: { status: "approved", hasProof: true },
      });
      expect(result.state).toBe("blocked");
      expect(result.blockers.map((b) => b.code)).toContain("registration_terminal");
    }
    const rejected = verdict({
      registration: { status: "rejected" },
      payment: { status: "approved", hasProof: true },
    });
    expect(rejected.state).toBe("blocked");
    expect(rejected.nextAction.code).toBe("reopen_registration");
  });
});

describe("resolveConfirmation — readiness score", () => {
  it("rises monotonically along the happy path", () => {
    const scores = [
      verdict({ payment: null }).readinessScore,
      verdict({ payment: { status: "submitted", hasProof: false } }).readinessScore,
      verdict({ payment: { status: "pending_verification", hasProof: true } }).readinessScore,
      verdict({ payment: { status: "approved", hasProof: true } }).readinessScore,
      verdict({
        registration: { status: "approved" },
        payment: { status: "approved", hasProof: true },
      }).readinessScore,
    ];
    for (let i = 1; i < scores.length; i += 1) {
      expect(scores[i]!).toBeGreaterThan(scores[i - 1]!);
    }
    expect(scores.at(-1)).toBe(100);
  });

  it("stays within 0..100 for both ladders", () => {
    const weightSum = (weights: Record<string, number>) =>
      Object.values(weights).reduce((total, value) => total + value, 0);
    expect(weightSum(READINESS_WEIGHTS_PAID)).toBe(100);
    expect(weightSum(READINESS_WEIGHTS_FREE)).toBe(100);

    const blocked = verdict({ payment: { status: "rejected", hasProof: true } });
    expect(blocked.readinessScore).toBeGreaterThanOrEqual(0);
    expect(blocked.readinessScore).toBeLessThanOrEqual(100);
  });

  it("is derived, never carried in from the input", () => {
    const a = verdict({ payment: { status: "approved", hasProof: true } });
    const b = verdict({ payment: { status: "approved", hasProof: true } });
    expect(a.readinessScore).toBe(b.readinessScore);
    expect(a.nextAction).toEqual(b.nextAction);
  });
});

describe("registration number", () => {
  it("formats from the immutable sequence", () => {
    expect(formatRegistrationNumber(1)).toBe("REG-000001");
    expect(formatRegistrationNumber(123456)).toBe("REG-123456");
    expect(formatRegistrationNumber(1234567)).toBe("REG-1234567");
  });

  it("rejects a non-positive or fractional sequence", () => {
    expect(() => formatRegistrationNumber(0)).toThrow(RangeError);
    expect(() => formatRegistrationNumber(-2)).toThrow(RangeError);
    expect(() => formatRegistrationNumber(1.5)).toThrow(RangeError);
  });
});

describe("labels", () => {
  it("names every state", () => {
    for (const state of Object.keys(CONFIRMATION_STATE_LABELS)) {
      expect(CONFIRMATION_STATE_LABELS[state as never]).toBeTruthy();
    }
  });
});
