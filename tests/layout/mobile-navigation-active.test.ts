import { describe, expect, it } from "vitest";
import { isMobileNavItemActive } from "@/components/mobile/MobileBottomNav";

describe("mobile tournament navigation", () => {
  it("stays active on standalone tournament pages", () => {
    expect(isMobileNavItemActive("/workspace/tournaments", "/workspace/tournaments")).toBe(true);
    expect(isMobileNavItemActive("/workspace/tournaments", "/tournaments/standalone-id")).toBe(
      true,
    );
  });

  it("stays active on events and tournaments inside events", () => {
    expect(isMobileNavItemActive("/workspace/tournaments", "/events/event-id")).toBe(true);
    expect(isMobileNavItemActive("/workspace/tournaments", "/events/event-id/tournament-id")).toBe(
      true,
    );
  });

  it("does not mark More active for event pages", () => {
    const primaryPaths = ["/workspace/tournaments", "/registrations", "/clubs"];
    const hasActivePrimaryItem = primaryPaths.some((path) =>
      isMobileNavItemActive(path, "/events/event-id"),
    );

    expect(hasActivePrimaryItem).toBe(true);
  });
});
