// Phase 9.2 — PayU test-checkout selection gate.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  PAYMENT_PROVIDERS,
  listSelectablePaymentProviders,
  validateTournamentPaymentSettings,
} from "@/lib/payment";
import { resolveProviderSelectionContext } from "@/services/payment/providerSelection.server";

const PAYU_TEST_ENV = { PAYU_TEST_CHECKOUT: "true", PAYU_KEY: "K", PAYU_SALT: "S" };
const ids = (env: Record<string, string>) =>
  listSelectablePaymentProviders(resolveProviderSelectionContext(env)).map((p) => p.id);

describe("Phase 9.2 — PayU selection gate", () => {
  it("shows PayU when PAYU_TEST_CHECKOUT=true", () => {
    expect(ids(PAYU_TEST_ENV)).toContain("payu");
  });
  it("hides PayU when PAYU_TEST_CHECKOUT=false or absent", () => {
    expect(ids({ ...PAYU_TEST_ENV, PAYU_TEST_CHECKOUT: "false" })).not.toContain("payu");
    expect(ids({ PAYU_KEY: "K", PAYU_SALT: "S" })).not.toContain("payu");
  });
  it("Phase 9.5: shows PayU for live only when PAYU_ALLOW_LIVE=true", () => {
    const live = { PAYU_KEY: "K", PAYU_SALT: "S", PAYU_MODE: "live" };
    expect(ids({ ...live, PAYU_ALLOW_LIVE: "true" })).toContain("payu");
    expect(ids(live)).not.toContain("payu");
    expect(ids({ ...PAYU_TEST_ENV, PAYU_MODE: "live" })).not.toContain("payu");
  });
  it("keeps existing providers and the registry unchanged", () => {
    expect(ids(PAYU_TEST_ENV)).toContain("qr_upi");
    expect(PAYMENT_PROVIDERS.payu.available).toBe(false);
  });
  it("accepts a non-zero PayU fee only when gated on; free fee still valid", () => {
    const on = resolveProviderSelectionContext(PAYU_TEST_ENV);
    const s = validateTournamentPaymentSettings(
      { provider: "payu", entryFee: 100, currency: "INR" },
      on,
    );
    expect(s.provider).toBe("payu");
    expect(s.entryFee).toBe(100);
    expect(() =>
      validateTournamentPaymentSettings({ provider: "payu", entryFee: 100 }, {}),
    ).toThrow();
    expect(validateTournamentPaymentSettings({ provider: null, entryFee: 0 }, on).entryFee).toBe(0);
  });
  it("the selection context exposes only booleans, never secrets", () => {
    const ctx = resolveProviderSelectionContext(PAYU_TEST_ENV);
    expect(Object.values(ctx).every((v) => typeof v === "boolean")).toBe(true);
    expect(JSON.stringify(ctx)).not.toContain('S"');
  });
  it("no client code references PAYU_SALT", () => {
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((f) =>
        statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
      );
    const client = [...walk("src/components"), ...walk("src/routes")].filter(
      (f) => !f.includes("/api/"),
    );
    for (const f of client) expect(readFileSync(f, "utf8")).not.toContain("PAYU_SALT");
  });
});
