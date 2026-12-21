// Campaign recipient normalization: uploaded Indian formats become the
// digits-only international number Meta expects. Nothing else in the WhatsApp
// stack is involved.

import { describe, expect, it } from "vitest";

import {
  formatCampaignPhoneForDisplay,
  isMetaReadyRecipient,
  normalizeCampaignPhoneNumber,
} from "@/lib/notifications/whatsapp";

describe("normalizeCampaignPhoneNumber", () => {
  it("prepends 91 to a plain 10-digit Indian mobile number", () => {
    expect(normalizeCampaignPhoneNumber("9391993975")).toBe("919391993975");
  });

  it("accepts the +91 format", () => {
    expect(normalizeCampaignPhoneNumber("+919391993975")).toBe("919391993975");
  });

  it("accepts the 91 format without a plus", () => {
    expect(normalizeCampaignPhoneNumber("919391993975")).toBe("919391993975");
  });

  it("strips spaces", () => {
    expect(normalizeCampaignPhoneNumber("+91 9391993975")).toBe("919391993975");
    expect(normalizeCampaignPhoneNumber("91 9391 993975")).toBe("919391993975");
  });

  it("strips hyphens and parentheses", () => {
    expect(normalizeCampaignPhoneNumber("+91-9391993975")).toBe("919391993975");
    expect(normalizeCampaignPhoneNumber("(+91) 9391-993975")).toBe("919391993975");
  });

  it("never double-prefixes an already normalized number", () => {
    expect(normalizeCampaignPhoneNumber("919391993975")).toBe("919391993975");
    expect(normalizeCampaignPhoneNumber("+91 91 9391993975")).not.toBe("9191919391993975");
  });

  it("treats every representation of one number as the same recipient", () => {
    const inputs = ["9391993975", "+91 9391993975", "919391993975", "+91-9391993975"];
    const normalized = new Set(inputs.map((value) => normalizeCampaignPhoneNumber(value)));
    expect(normalized).toEqual(new Set(["919391993975"]));
  });

  it("drops the national trunk prefix", () => {
    expect(normalizeCampaignPhoneNumber("09391993975")).toBe("919391993975");
  });

  it("rejects short numbers", () => {
    expect(normalizeCampaignPhoneNumber("93919")).toBeNull();
    expect(normalizeCampaignPhoneNumber("939199397")).toBeNull();
  });

  it("rejects invalid characters", () => {
    expect(normalizeCampaignPhoneNumber("93919abc75")).toBeNull();
    expect(normalizeCampaignPhoneNumber("not a number")).toBeNull();
    expect(normalizeCampaignPhoneNumber("")).toBeNull();
    expect(normalizeCampaignPhoneNumber(null)).toBeNull();
  });

  it("rejects a 10-digit number that is not an Indian mobile number", () => {
    expect(normalizeCampaignPhoneNumber("1234567890")).toBeNull();
  });

  it("keeps other country codes untouched", () => {
    expect(normalizeCampaignPhoneNumber("+1 415 555 0132")).toBe("14155550132");
  });
});

describe("Meta-readiness and display", () => {
  it("accepts only digits-only international numbers", () => {
    expect(isMetaReadyRecipient("919391993975")).toBe(true);
    expect(isMetaReadyRecipient("9391993975")).toBe(false);
    expect(isMetaReadyRecipient("+919391993975")).toBe(false);
  });

  it("shows the normalized number in a readable form", () => {
    expect(formatCampaignPhoneForDisplay("919391993975")).toBe("+91 9391993975");
    expect(formatCampaignPhoneForDisplay("14155550132")).toBe("+14155550132");
  });
});
