// Phase 6.3 P1 #1 / #3 — participant wording per payment method, and the
// gateway public-context data filter.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { PAYMENT_STATUS_LABELS, participantPaymentStatusLabel } from "@/lib/payment";
import { resolveConfirmation } from "@/lib/registration/confirmation";

describe("participant payment wording — gateway", () => {
  it("replaces manual proof wording for a submitted gateway payment", () => {
    expect(participantPaymentStatusLabel("submitted", { method: "gateway" })).toBe(
      "Awaiting payment confirmation",
    );
    expect(participantPaymentStatusLabel("pending_verification", { method: "gateway" })).toBe(
      "Awaiting payment confirmation",
    );
  });

  it("keeps the successful and failed wording unchanged", () => {
    expect(participantPaymentStatusLabel("approved", { method: "gateway" })).toBe(
      PAYMENT_STATUS_LABELS.approved,
    );
    expect(participantPaymentStatusLabel("rejected", { method: "gateway" })).toBe(
      PAYMENT_STATUS_LABELS.rejected,
    );
  });
});

describe("participant payment wording — manual methods unchanged", () => {
  for (const method of ["upi_qr", "bank_transfer", "upi_intent"] as const) {
    it(`keeps existing wording for ${method}`, () => {
      expect(participantPaymentStatusLabel("submitted", { method })).toBe(
        PAYMENT_STATUS_LABELS.submitted,
      );
      expect(participantPaymentStatusLabel("pending_verification", { method })).toBe(
        PAYMENT_STATUS_LABELS.pending_verification,
      );
    });
  }

  it("still reports the re-upload label for manual payments", () => {
    expect(
      participantPaymentStatusLabel("submitted", {
        method: "upi_qr",
        hasScreenshot: false,
        reuploadRequestedAt: "2026-01-01T00:00:00Z",
      }),
    ).toBe("Needs re-upload");
  });

  it("falls back to manual wording when the method is unknown", () => {
    expect(participantPaymentStatusLabel("submitted")).toBe(PAYMENT_STATUS_LABELS.submitted);
  });
});

describe("confirmation next action — wording follows the method", () => {
  const base = {
    registration: { status: "payment_pending" as const },
    form: { approvalMode: "on_payment" as const },
  };

  it("uses provider wording for a gateway payment awaiting confirmation", () => {
    const result = resolveConfirmation({
      ...base,
      payment: { status: "submitted", hasProof: false, method: "gateway" },
    });
    expect(result.nextAction.description).toBe(
      "Waiting for the payment provider to confirm your payment.",
    );
    expect(result.nextAction.description).not.toMatch(/screenshot/i);
    expect(result.state).toBe("awaiting_payment");
  });

  it("uses provider wording while a gateway payment is pending verification", () => {
    const result = resolveConfirmation({
      ...base,
      payment: { status: "pending_verification", hasProof: false, method: "gateway" },
    });
    expect(result.nextAction.description).not.toMatch(/screenshot|proof/i);
  });

  it("keeps the manual proof wording for qr_upi", () => {
    const result = resolveConfirmation({
      ...base,
      payment: { status: "submitted", hasProof: false, method: "upi_qr" },
    });
    expect(result.nextAction.description).toBe(
      "A payment was started but no screenshot has been uploaded yet.",
    );
  });

  it("keeps the existing wording when no method is supplied", () => {
    const result = resolveConfirmation({
      ...base,
      payment: { status: "submitted", hasProof: false },
    });
    expect(result.nextAction.code).toBe("await_payment_proof");
    expect(result.nextAction.description).toBe(
      "A payment was started but no screenshot has been uploaded yet.",
    );
  });
});

describe("public payment context — gateway data filtering", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/services/payment/publicPayment.functions.ts"),
    "utf8",
  );

  it("withholds manual instruction fields for gateway tournaments", () => {
    const decorate = source.slice(source.indexOf("function decorate"));
    const gatewayBranch = decorate.slice(
      decorate.indexOf('requirement.method === "gateway"'),
      decorate.indexOf("payment: raw.payment"),
    );
    expect(gatewayBranch).toContain("upiId: null");
    expect(gatewayBranch).toContain("accountHolderName: null");
    expect(gatewayBranch).toContain("mobileNumber: null");
    expect(gatewayBranch).toContain("qrImagePath: null");
    expect(gatewayBranch).toContain("text: []");
  });

  it("keeps the manual branch intact", () => {
    expect(source).toContain("qrImagePath: method.qrImagePath");
    expect(source).toContain("text: instructionCopy.text");
  });
});

describe("public status payload exposes the payment method", () => {
  it("the migration adds method/provider to the participant payload", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "db/migrations/20260854000000_public_status_payment_method.sql"),
      "utf8",
    );
    expect(sql).toContain("'method', pay.method");
    expect(sql).toContain("'provider', pay.provider");
    expect(sql).toContain("'has_proof', pay.screenshot_path is not null");
  });
});
