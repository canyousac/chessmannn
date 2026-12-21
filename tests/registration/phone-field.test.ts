// Registration phone field: +91 prefix, 10-digit Indian mobile validation,
// and paste normalization for "+91 …", "91 …", "91922…" and "0…" formats.

import { describe, expect, it } from "vitest";

import { getFieldEntry } from "@/lib/registration/fieldRegistry";
import {
  INDIAN_MOBILE,
  isValidRegistrationPhone,
  normalizeRegistrationPhoneInput,
  PHONE_VALIDATION_MESSAGE,
} from "@/lib/registration/phone";

describe("normalizeRegistrationPhoneInput", () => {
  it("keeps a bare 10-digit mobile number", () => {
    expect(normalizeRegistrationPhoneInput("9221234567")).toBe("9221234567");
  });

  it("strips a +91 prefix with spaces", () => {
    expect(normalizeRegistrationPhoneInput("+91 92212 34567")).toBe("9221234567");
  });

  it("strips a 91 prefix with a space", () => {
    expect(normalizeRegistrationPhoneInput("91 9221234567")).toBe("9221234567");
  });

  it("strips a glued 91 prefix without double-prefixing", () => {
    expect(normalizeRegistrationPhoneInput("919221234567")).toBe("9221234567");
  });

  it("strips the national trunk prefix 0", () => {
    expect(normalizeRegistrationPhoneInput("09221234567")).toBe("9221234567");
  });

  it("ignores formatting characters", () => {
    expect(normalizeRegistrationPhoneInput("+91-92212-34567")).toBe("9221234567");
  });

  it("keeps a genuine 10-digit mobile that starts with 91", () => {
    expect(normalizeRegistrationPhoneInput("9198765432")).toBe("9198765432");
  });

  it("truncates over-long input to 10 digits", () => {
    expect(normalizeRegistrationPhoneInput("922123456789")).toBe("9221234567");
  });
});

describe("isValidRegistrationPhone", () => {
  it("accepts a 10-digit mobile starting 6-9", () => {
    expect(isValidRegistrationPhone("9221234567")).toBe(true);
    expect(isValidRegistrationPhone("6000000000")).toBe(true);
  });

  it("rejects short, long, or non-mobile numbers", () => {
    expect(isValidRegistrationPhone("922123456")).toBe(false);
    expect(isValidRegistrationPhone("92212345678")).toBe(false);
    expect(isValidRegistrationPhone("1221234567")).toBe(false);
    expect(isValidRegistrationPhone("")).toBe(false);
  });
});

describe("phone field registry validator", () => {
  const entry = getFieldEntry("phone", "phone");

  function schemaFor(config: Record<string, unknown>) {
    return entry.buildValidator({
      key: "phone",
      label: "Phone",
      type: "phone",
      required: true,
      config,
    } as never);
  }

  it("validates the default 10-digit Indian mobile rule", () => {
    const schema = schemaFor({});
    expect(schema.safeParse("9221234567").success).toBe(true);
    const bad = schema.safeParse("919221234567");
    expect(bad.success).toBe(false);
    if (!bad.success) {
      expect(bad.error.issues[0]?.message).toBe(PHONE_VALIDATION_MESSAGE);
    }
  });

  it("still honours an organizer-set custom pattern", () => {
    const schema = schemaFor({ pattern: "^\\d{8}$" });
    expect(schema.safeParse("12345678").success).toBe(true);
    expect(schema.safeParse("9221234567").success).toBe(false);
  });

  it("exposes the Indian mobile regex for reuse", () => {
    expect(INDIAN_MOBILE.test("9221234567")).toBe(true);
  });
});
