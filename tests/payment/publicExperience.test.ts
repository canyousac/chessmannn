// Phase 3.2 — public QR payment experience helpers (ADR-0028 §8).
//
// Pure coverage of the deep link, copy payloads, zoom clamp, confirmation copy
// and the shared upload rate limit. No React, no Supabase.

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  PROOF_RATE_LIMIT_MAX_ATTEMPTS,
  PROOF_RATE_LIMIT_WINDOW_MS,
  QR_MAX_ZOOM,
  QR_MIN_ZOOM,
  buildUpiDeepLink,
  clampQrZoom,
  copyableAmount,
  describePaymentConfirmation,
  evaluateProofRateLimit,
  formatRetryAfter,
  paymentAmountSummary,
} from "@/lib/payment";

describe("clampQrZoom", () => {
  it("keeps zoom inside the supported bounds", () => {
    expect(clampQrZoom(0.1)).toBe(QR_MIN_ZOOM);
    expect(clampQrZoom(99)).toBe(QR_MAX_ZOOM);
    expect(clampQrZoom(2.5)).toBe(2.5);
    expect(clampQrZoom(Number.NaN)).toBe(QR_MIN_ZOOM);
  });
});

describe("copyableAmount", () => {
  it("produces a plain paste-ready amount", () => {
    expect(copyableAmount(500)).toBe("500.00");
    expect(copyableAmount(499.5)).toBe("499.50");
    expect(copyableAmount(-1)).toBe("0.00");
  });
});

describe("buildUpiDeepLink", () => {
  it("returns null without a UPI ID", () => {
    expect(
      buildUpiDeepLink({ upiId: null, payeeName: "Club", amount: 500, currency: "INR" }),
    ).toBeNull();
    expect(
      buildUpiDeepLink({ upiId: "   ", payeeName: "Club", amount: 500, currency: "INR" }),
    ).toBeNull();
  });

  it("encodes payee, amount, currency and reference", () => {
    const link = buildUpiDeepLink({
      upiId: "club@upi",
      payeeName: "Chess Club",
      amount: 500,
      currency: "inr",
      reference: "REG-1234",
    });
    expect(link).toContain("upi://pay?");
    expect(link).toContain("pa=club%40upi");
    expect(link).toContain("pn=Chess+Club");
    expect(link).toContain("am=500.00");
    expect(link).toContain("cu=INR");
    expect(link).toContain("tn=REG-1234");
  });

  it("omits a zero amount", () => {
    const link = buildUpiDeepLink({
      upiId: "club@upi",
      payeeName: null,
      amount: 0,
      currency: "INR",
    });
    expect(link).not.toContain("am=");
  });
});

describe("describePaymentConfirmation", () => {
  it("treats submitted payments as pending verification", () => {
    const copy = describePaymentConfirmation("submitted");
    expect(copy.statusLabel).toBe("Pending verification");
    expect(copy.awaitingOrganizer).toBe(true);
    expect(describePaymentConfirmation("pending_verification").awaitingOrganizer).toBe(true);
  });

  it("reports terminal organizer decisions", () => {
    expect(describePaymentConfirmation("approved").awaitingOrganizer).toBe(false);
    expect(describePaymentConfirmation("rejected").statusLabel).toBe("Rejected");
  });
});

describe("paymentAmountSummary", () => {
  it("delegates to the engine formatter", () => {
    expect(paymentAmountSummary(500, "INR")).toContain("500");
  });
});

describe("evaluateProofRateLimit", () => {
  it("allows submissions up to the limit and records the attempt", () => {
    let attempts: readonly number[] = [];
    for (let index = 0; index < PROOF_RATE_LIMIT_MAX_ATTEMPTS; index += 1) {
      const result = evaluateProofRateLimit(attempts, 1000 + index);
      expect(result.allowed).toBe(true);
      attempts = result.attempts;
    }
    expect(attempts).toHaveLength(PROOF_RATE_LIMIT_MAX_ATTEMPTS);
  });

  it("blocks the next submission inside the window", () => {
    const attempts = Array.from({ length: PROOF_RATE_LIMIT_MAX_ATTEMPTS }, (_, i) => 1000 + i);
    const result = evaluateProofRateLimit(attempts, 2000);
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.retryAfterMs).toBeGreaterThan(0);
  });

  it("forgets attempts older than the window", () => {
    const attempts = Array.from({ length: PROOF_RATE_LIMIT_MAX_ATTEMPTS }, (_, i) => i);
    const result = evaluateProofRateLimit(attempts, PROOF_RATE_LIMIT_WINDOW_MS + 10_000);
    expect(result.allowed).toBe(true);
    expect(result.attempts).toHaveLength(1);
  });

  it("honours custom windows", () => {
    const result = evaluateProofRateLimit([0], 10, { maxAttempts: 1, windowMs: 100 });
    expect(result.allowed).toBe(false);
    expect(result.retryAfterMs).toBe(90);
  });
});

describe("formatRetryAfter", () => {
  it("renders seconds and minutes", () => {
    expect(formatRetryAfter(1_000)).toBe("1 second");
    expect(formatRetryAfter(30_000)).toBe("30 seconds");
    expect(formatRetryAfter(90_000)).toBe("2 minutes");
  });
});

describe("Phase 6.5 P2 — registration centre polish", () => {
  const read = (p: string) => readFileSync(p, "utf8");

  it("revalidates the public payment context on mount and focus", () => {
    const source = read("src/services/payment/publicPayment.queries.ts");
    expect(source).toContain('refetchOnMount: "always"');
    expect(source).toContain("refetchOnWindowFocus: true");
  });

  it("refetches the payment context when the payment step becomes active", () => {
    // The registration flow moved from the route file into this component.
    const source = read("src/components/registration/public/PublicRegistrationFlow.tsx");
    expect(source).toContain("void paymentRefetch()");
  });

  it("does not duplicate a heading above the Cashfree panel", () => {
    const step = read("src/components/registration/public/PaymentStep.tsx");
    const gateway = step.slice(step.indexOf('requirement.method === "gateway"'));
    expect(gateway).not.toContain("Pay the entry fee");
    expect(gateway).toContain("CashfreeCheckoutPanel");
  });

  it("keeps the retry CTA near the failure alert on mobile", () => {
    const panel = read("src/components/payment/CashfreeCheckoutPanel.tsx");
    expect(panel).toContain("order-last");
    expect(panel).toContain('className="min-h-11 w-full"');
  });
});

describe("Scan & pay QR download", () => {
  const read = (p: string) => readFileSync(p, "utf8");

  it("offers a download inside the fullscreen QR viewer", () => {
    const source = read("src/components/payment/PaymentQrImage.tsx");
    const dialog = source.slice(source.indexOf("<Dialog open={fullscreen}"));
    expect(dialog).toContain("Download QR code");
    expect(dialog).toContain('aria-label="Download QR code"');
  });

  it("prefetches the QR image so the download click stays synchronous", () => {
    const source = read("src/components/payment/PaymentQrImage.tsx");
    expect(source).toContain("prefetchedUrl");
    expect(source).toContain("downloadObjectUrl(prefetchedUrl");
  });
});
