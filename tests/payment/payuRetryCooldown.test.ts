import { describe, expect, it } from "vitest";

import {
  PAYU_RETRY_COOLDOWN_MS,
  payuRetryWaitSeconds,
  toPayuCheckoutFailure,
  PayuCheckoutError,
} from "@/services/payment/payuCheckout.server";

const at = Date.parse("2026-10-23T17:40:00Z");

describe("PayU retry cooldown", () => {
  it("is one minute", () => expect(PAYU_RETRY_COOLDOWN_MS).toBe(60_000));
  it("blocks a new attempt 10s after the previous handoff", () =>
    expect(payuRetryWaitSeconds(new Date(at).toISOString(), at + 10_000)).toBe(50));
  it("allows a new attempt after 60s", () =>
    expect(payuRetryWaitSeconds(new Date(at).toISOString(), at + 60_000)).toBe(0));
  it("never blocks when there is no earlier handoff", () =>
    expect(payuRetryWaitSeconds(null, at)).toBe(0));
  it("tells the registrant to wait", () =>
    expect(toPayuCheckoutFailure(new PayuCheckoutError("retry_cooldown")).message).toMatch(
      /wait a minute/,
    ));
});
