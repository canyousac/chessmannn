import { describe, expect, it } from "vitest";
import { shouldSkipStartupBrandIntro } from "@/lib/startupPaths";

describe("shouldSkipStartupBrandIntro", () => {
  it.each(["/t/live-event", "/event/public-event", "/status/0c938cd4572342bfb89737d30c46bd57"])(
    "skips the startup overlay for public route %s",
    (pathname) => {
      expect(shouldSkipStartupBrandIntro(pathname)).toBe(true);
    },
  );

  it.each(["/status", "/login", "/dashboard"])(
    "keeps the startup overlay for app route %s",
    (pathname) => {
      expect(shouldSkipStartupBrandIntro(pathname)).toBe(false);
    },
  );
});
