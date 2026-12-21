import { describe, expect, it } from "vitest";
import {
  initialsFor,
  isPlaceholderOrganizationName,
  normalizeOrganizationName,
  organizationNameError,
} from "@/services/organization/organization-identity";

describe("organization identity", () => {
  it("detects bootstrap placeholder names", () => {
    expect(isPlaceholderOrganizationName("msiva5717@gmail.com's Organization")).toBe(true);
    expect(isPlaceholderOrganizationName("My Organization")).toBe(true);
    expect(isPlaceholderOrganizationName("")).toBe(true);
    expect(isPlaceholderOrganizationName(null)).toBe(true);
    expect(isPlaceholderOrganizationName("Kings Chess Academy")).toBe(false);
  });

  it("normalizes and validates names", () => {
    expect(normalizeOrganizationName("  Kings   Chess  Club ")).toBe("Kings Chess Club");
    expect(organizationNameError("K")).toMatch(/2 characters/);
    expect(organizationNameError("x".repeat(81))).toMatch(/80 characters/);
    expect(organizationNameError("Kings Chess Club")).toBeNull();
  });

  it("builds avatar initials", () => {
    expect(initialsFor("Kings Chess Academy")).toBe("KC");
    expect(initialsFor("siva@email.com")).toBe("SE");
    expect(initialsFor("")).toBe("?");
  });
});
