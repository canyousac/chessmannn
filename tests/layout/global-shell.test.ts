import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const shell =
  read("src/routes/_authenticated/route.tsx") + read("src/components/workspace/WorkspaceShell.tsx");
const notifications = read("src/components/notifications/NotificationBell.tsx");

describe("authenticated global shell", () => {
  it("uses the full viewport without a global header row", () => {
    expect(shell).toContain('className="flex h-dvh overflow-hidden bg-background"');
    expect(shell).not.toContain('<header className="flex h-14');
    expect(shell).not.toContain("h-screen overflow-hidden");
  });

  it("keeps the existing notification control floating at the top-right", () => {
    expect(shell).toContain("fixed right-3 top-3");
    expect(shell).toContain("<NotificationBell />");
    expect(notifications).toContain("Notifications, ${unreadCount} unread");
    expect(notifications).toContain("min-h-11 min-w-11 rounded-full");
  });

  it("navigates on mobile through the bottom tab bar, not a second hamburger", () => {
    expect(shell).toContain("<MobileBottomNav");
    expect(shell).toContain("<MobileMoreSheet");
    expect(shell).not.toContain('aria-label="Open navigation"');
    // The desktop sidebar contents stay in place.
    expect(shell).toContain("<SidebarContents");
  });
});
