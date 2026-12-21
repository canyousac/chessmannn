import { describe, expect, it } from "vitest";
import { ORGANIZATION_NAV, isWorkspaceNavItemActive } from "@/components/layout/WorkspaceSidebar";

const tournaments = ORGANIZATION_NAV.find((item) => item.to === "/workspace/tournaments");

describe("workspace tournament navigation", () => {
  it("is active throughout standalone tournament pages", () => {
    expect(tournaments).toBeDefined();
    if (!tournaments) return;

    expect(isWorkspaceNavItemActive(tournaments, "/workspace/tournaments")).toBe(true);
    expect(isWorkspaceNavItemActive(tournaments, "/tournaments/more-than-60-players")).toBe(true);
  });

  it("is also active throughout event detail pages", () => {
    expect(tournaments).toBeDefined();
    if (!tournaments) return;

    expect(isWorkspaceNavItemActive(tournaments, "/events/event-id")).toBe(true);
    expect(isWorkspaceNavItemActive(tournaments, "/events/event-id/settings")).toBe(true);
  });

  it("does not become active in unrelated workspaces", () => {
    expect(tournaments).toBeDefined();
    if (!tournaments) return;

    expect(isWorkspaceNavItemActive(tournaments, "/registrations")).toBe(false);
  });
});
