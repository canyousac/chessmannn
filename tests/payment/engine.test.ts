// Phase 3.1 — payment domain engine tests (ADR-0028).
//
// Pure engine coverage only: providers, status machine, requirement resolution,
// settings validation and proof validation. No Supabase, no React.

import { describe, expect, it } from "vitest";

import {
  PAYMENT_PROVIDER_IDS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  PROOF_ACCEPTED_TYPES,
  PROOF_MAX_BYTES,
  PaymentConfigError,
  allowedPaymentTransitions,
  assertPaymentProviderAvailable,
  canTransitionPayment,
  evaluatePaymentTransition,
  formatPaymentAmount,
  getPaymentProvider,
  initialPaymentStatus,
  isAwaitingVerification,
  isPaymentProviderAvailable,
  isPaymentProviderId,
  isPaymentStatus,
  isReachableNow,
  isTerminalPaymentStatus,
  isUpiId,
  isUtr,
  listAvailablePaymentProviders,
  listReservedPaymentProviders,
  normalizeUpiId,
  normalizeUtr,
  proofExtension,
  proofObjectPath,
  resolvePaymentRequirement,
  shouldCollectPayment,
  validateOrganizationPaymentMethod,
  validatePaymentProof,
  validatePaymentProofFile,
  validateTournamentPaymentSettings,
  type OrganizationPaymentMethodConfig,
  type TournamentPaymentSettings,
} from "@/lib/payment";

const METHOD: OrganizationPaymentMethodConfig = {
  provider: "qr_upi",
  active: true,
  upiId: "organizer@okhdfcbank",
  accountHolderName: "Gambit Chess Club",
  qrImagePath: "org/qr.png",
  instructions: "Pay and upload the screenshot",
};

const SETTINGS: TournamentPaymentSettings = {
  provider: "qr_upi",
  entryFee: 500,
  currency: "INR",
  instructions: null,
  verificationMode: "manual",
};

describe("payment provider registry", () => {
  it("exposes QR UPI as the only Phase 3 provider", () => {
    expect(listAvailablePaymentProviders().map((p) => p.id)).toEqual(["qr_upi"]);
    expect(isPaymentProviderAvailable("qr_upi")).toBe(true);
    expect(listReservedPaymentProviders().length).toBeGreaterThan(0);
    for (const reserved of listReservedPaymentProviders()) {
      expect(reserved.available).toBe(false);
      expect(() => assertPaymentProviderAvailable(reserved.id)).toThrow(PaymentConfigError);
    }
  });

  it("recognises only registered provider ids", () => {
    for (const id of PAYMENT_PROVIDER_IDS) expect(isPaymentProviderId(id)).toBe(true);
    expect(isPaymentProviderId("bitcoin")).toBe(false);
    expect(isPaymentProviderId(3)).toBe(false);
  });

  it("declares QR UPI capabilities used by the UI", () => {
    const provider = getPaymentProvider("qr_upi");
    expect(provider.method).toBe("upi_qr");
    expect(provider.capabilities.requiresProofUpload).toBe(true);
    expect(provider.capabilities.requiresQrImage).toBe(true);
    expect(provider.capabilities.supportsUtr).toBe(true);
    expect(provider.capabilities.supportsUpiId).toBe(true);
  });
});

describe("payment status state machine", () => {
  it("covers the Phase 3 lifecycle", () => {
    expect([...PAYMENT_STATUSES].sort()).toEqual(
      ["approved", "pending_verification", "rejected", "submitted"].sort(),
    );
    expect(isPaymentStatus("approved")).toBe(true);
    expect(isPaymentStatus("refunded")).toBe(false);
    for (const status of PAYMENT_STATUSES) {
      expect(PAYMENT_STATUS_LABELS[status]).toBeTruthy();
    }
  });

  it("moves a fresh upload to pending verification", () => {
    expect(initialPaymentStatus({ screenshotPath: "a/b/proof.png" })).toBe("pending_verification");
    expect(initialPaymentStatus({ screenshotPath: null })).toBe("submitted");
    expect(canTransitionPayment("submitted", "pending_verification")).toBe(true);
    expect(isReachableNow("submitted", "pending_verification")).toBe(true);
    expect(isAwaitingVerification("pending_verification")).toBe(true);
  });

  it("treats approval as terminal", () => {
    expect(isTerminalPaymentStatus("approved")).toBe(true);
    expect(allowedPaymentTransitions("approved")).toEqual([]);
    expect(canTransitionPayment("approved", "rejected")).toBe(false);
    expect(evaluatePaymentTransition("approved", "rejected").allowed).toBe(false);
  });

  it("enables verification transitions in Phase 3.5 without allowing skips", () => {
    expect(canTransitionPayment("pending_verification", "approved")).toBe(true);
    expect(isReachableNow("pending_verification", "approved")).toBe(true);
    expect(canTransitionPayment("submitted", "approved")).toBe(false);
  });
});

describe("payment requirement resolution", () => {
  it("skips payment when nothing is configured or entry is free", () => {
    expect(resolvePaymentRequirement({ settings: null, method: null }).required).toBe(false);
    const free = resolvePaymentRequirement({
      settings: { ...SETTINGS, entryFee: 0 },
      method: METHOD,
    });
    expect(free.required).toBe(false);
    expect(free.formattedAmount).toContain("0");
  });

  it("requires payment but is not ready without an active method", () => {
    const inactive = resolvePaymentRequirement({
      settings: SETTINGS,
      method: { ...METHOD, active: false },
    });
    expect(inactive.required).toBe(true);
    expect(inactive.ready).toBe(false);
    expect(shouldCollectPayment({ settings: SETTINGS, method: null })).toBe(false);
  });

  it("is ready with a matching active method", () => {
    const requirement = resolvePaymentRequirement({ settings: SETTINGS, method: METHOD });
    expect(requirement.required).toBe(true);
    expect(requirement.ready).toBe(true);
    expect(requirement.amount).toBe(500);
    expect(requirement.provider).toBe("qr_upi");
    expect(requirement.requiresProofUpload).toBe(true);
    expect(shouldCollectPayment({ settings: SETTINGS, method: METHOD })).toBe(true);
  });

  it("rejects a method that does not match the tournament provider", () => {
    const mismatch = resolvePaymentRequirement({
      settings: SETTINGS,
      method: { ...METHOD, provider: "bank_transfer" },
    });
    expect(mismatch.ready).toBe(false);
  });

  it("is not ready when the QR details are incomplete", () => {
    const incomplete = resolvePaymentRequirement({
      settings: SETTINGS,
      method: { ...METHOD, upiId: null, qrImagePath: null },
    });
    expect(incomplete.ready).toBe(false);
  });
});

describe("payment settings validation", () => {
  it("normalizes and accepts a valid organization method", () => {
    const result = validateOrganizationPaymentMethod({
      organizationName: " Gambit Chess Club ",
      provider: "qr_upi",
      active: true,
      upiId: "  Organizer@OKHDFCBANK ",
      accountHolderName: " Gambit Chess Club ",
      qrImagePath: "org/qr.png",
      instructions: "  Pay via UPI  ",
    });
    expect(result.upiId).toBe("organizer@okhdfcbank");
    expect(result.accountHolderName).toBe("Gambit Chess Club");
    expect(result.instructions).toBe("Pay via UPI");
  });

  it("rejects invalid UPI ids and unavailable providers", () => {
    expect(isUpiId("organizer@okhdfcbank")).toBe(true);
    expect(isUpiId("not-a-upi-id")).toBe(false);
    expect(normalizeUpiId("  Organizer@OKHDFCBANK  ")).toBe("organizer@okhdfcbank");
    expect(() =>
      validateOrganizationPaymentMethod({
        organizationName: "Gambit Chess Club",
        provider: "qr_upi",
        active: true,
        upiId: "nope",
      }),
    ).toThrow(PaymentConfigError);
    expect(() =>
      validateOrganizationPaymentMethod({
        organizationName: "Gambit Chess Club",
        provider: "razorpay",
        active: true,
      }),
    ).toThrow(PaymentConfigError);
  });

  it("validates tournament settings and rejects absurd fees", () => {
    const settings = validateTournamentPaymentSettings({
      provider: "qr_upi",
      entryFee: 500,
      currency: "inr",
    });
    expect(settings.currency).toBe("INR");
    expect(settings.entryFee).toBe(500);
    expect(() => validateTournamentPaymentSettings({ provider: "qr_upi", entryFee: -1 })).toThrow(
      PaymentConfigError,
    );
    expect(() =>
      validateTournamentPaymentSettings({ provider: "qr_upi", entryFee: 1_000_000_000 }),
    ).toThrow(PaymentConfigError);
  });

  it("formats amounts for display", () => {
    expect(formatPaymentAmount(500, "INR")).toMatch(/500/);
  });
});

describe("payment proof validation", () => {
  it("accepts a reasonable screenshot", () => {
    const ok = validatePaymentProofFile({ type: "image/png", size: 1024 });
    expect(ok.ok).toBe(true);
    expect(PROOF_ACCEPTED_TYPES).toContain("image/png");
  });

  it("rejects oversized files and unsupported types", () => {
    expect(validatePaymentProofFile({ type: "image/png", size: PROOF_MAX_BYTES + 1 }).ok).toBe(
      false,
    );
    expect(validatePaymentProofFile({ type: "application/pdf", size: 10 }).ok).toBe(false);
  });

  it("normalizes UTRs and rejects malformed ones", () => {
    expect(isUtr("412345678901")).toBe(true);
    expect(isUtr("abc")).toBe(false);
    expect(normalizeUtr("  412345678901 ")).toBe("412345678901");
    expect(normalizeUtr("   ")).toBeNull();
  });

  it("requires a screenshot when the provider demands proof", () => {
    expect(() =>
      validatePaymentProof({ screenshotPath: null }, { requireScreenshot: true }),
    ).toThrow(PaymentConfigError);
    const proof = validatePaymentProof(
      { screenshotPath: "org/token/proof-1.png", utr: " 412345678901 ", notes: " thanks " },
      { requireScreenshot: true },
    );
    expect(proof.utr).toBe("412345678901");
    expect(proof.notes).toBe("thanks");
  });

  it("builds a proof path inside the registration's own prefix", () => {
    expect(proofExtension("image/jpeg")).toBe("jpg");
    const path = proofObjectPath({
      organizationId: "org-1",
      registrationToken: "tok-1",
      contentType: "image/png",
    });
    expect(path.startsWith("org-1/tok-1/")).toBe(true);
    expect(path.endsWith(".png")).toBe(true);
  });
});
