import { describe, expect, it } from "vitest";
import { audienceForRole, clampStep, tourStepsFor } from "@/lib/onboarding/tour-steps";

describe("onboarding tour steps", () => {
  it("gives organizers the full tour ending in finish", () => {
    const ids = tourStepsFor(audienceForRole("owner")).map((s) => s.id);
    expect(ids).toContain("create");
    expect(ids).toHaveLength(8);
    expect(ids.at(-1)).toBe("finish");
  });
  it("hides organizer-only controls from arbiters", () => {
    const ids = tourStepsFor(audienceForRole("orbiter")).map((s) => s.id);
    expect(ids).not.toContain("create");
    expect(ids).not.toContain("registration");
  });
  it("clamps resumed steps into range", () => {
    expect(clampStep(-3, 8)).toBe(0);
    expect(clampStep(42, 8)).toBe(7);
    expect(clampStep(Number.NaN, 8)).toBe(0);
  });
});
