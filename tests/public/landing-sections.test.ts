import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isLandingSection, landingSectionHref } from "@/lib/public/landing-sections";

const landingRoute = readFileSync("src/routes/index.tsx", "utf8");

describe("landing section deep links", () => {
  it("only treats features and how as landing sections", () => {
    expect(isLandingSection("features")).toBe(true);
    expect(isLandingSection("how")).toBe(true);
    expect(isLandingSection("docs")).toBe(false);
    expect(isLandingSection(undefined)).toBe(false);
  });

  it("keeps the root redirect for ordinary visits but allows section deep links", () => {
    expect(landingSectionHref("how")).toBe("/?section=how#how");
    expect(landingRoute).toContain("isLandingSection(section)");
    expect(landingRoute).toContain('redirect({ to: "/tournaments", statusCode: 307 })');
    expect(landingRoute).toContain('id="features"');
    expect(landingRoute).toContain('id="how"');
  });
});
