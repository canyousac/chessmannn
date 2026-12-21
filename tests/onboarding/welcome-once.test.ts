import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = readFileSync(
  resolve(process.cwd(), "src/components/onboarding/OnboardingTour.tsx"),
  "utf8",
);
const body = (name: string) =>
  src.slice(
    src.indexOf(`const ${name} = () =>`),
    src.indexOf("};", src.indexOf(`const ${name} = () =>`)),
  );

describe("tour welcome is offered only once", () => {
  it("starting the tour records it as done so it never returns", () => {
    expect(body("start")).toMatch(/completeOnboarding\(userId/);
    expect(body("start")).toMatch(/replay: true/);
  });
  it("skipping the tour records it as done", () => {
    expect(body("skip")).toMatch(/completeOnboarding\(userId/);
  });
  it("does not show the welcome when already completed", () => {
    expect(src).toMatch(/if \(state\?\.completed\) \{\s*setPhase\("idle"\)/);
  });
});
