/**
 * The workspace navigation gains an "Ads" entry (sponsored-card admin,
 * /admin/ads), shown to global administrators immediately after the Payments
 * entry — both in the desktop sidebar and the mobile More sheet.
 *
 * Source-shape assertions, in line with the existing layout suites.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ADS_NAV,
  GLOBAL_ADMIN_NAV,
  isWorkspaceNavItemActive,
} from "@/components/layout/WorkspaceSidebar";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const sidebar = read("src/components/layout/WorkspaceSidebar.tsx");
const shell = read("src/components/workspace/WorkspaceShell.tsx");
const sheet = read("src/components/mobile/MobileMoreSheet.tsx");
const route = read("src/routes/_authenticated/route.tsx");

describe("Ads navigation entry", () => {
  it("points at the sponsored-card admin page", () => {
    expect(ADS_NAV).toHaveLength(1);
    expect(ADS_NAV[0].to).toBe("/admin/ads");
    expect(ADS_NAV[0].label).toBe("Ads");
    expect(isWorkspaceNavItemActive(ADS_NAV[0], "/admin/ads")).toBe(true);
    expect(isWorkspaceNavItemActive(ADS_NAV[0], "/payment-collection")).toBe(false);
  });

  it("renders the global-admin links after Payments in the sidebar", () => {
    expect(sidebar).toMatch(
      /items=\{PAYMENTS_NAV\}[\s\S]{0,600}showAds && \([\s\S]{0,500}<NavLinks items=\{GLOBAL_ADMIN_NAV\}/,
    );
    expect(GLOBAL_ADMIN_NAV).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ to: "/admin/homepage-listings", label: "Homepage Listings" }),
        expect.objectContaining({ to: "/admin/ads", label: "Ads" }),
      ]),
    );
  });

  it("gates the entry on the global-administrator role, not academy admin", () => {
    expect(existsSync(resolve(process.cwd(), "src/services/academy/home-academy-role.ts"))).toBe(
      true,
    );
    expect(route).toContain("loadIsGlobalAdmin");
    expect(route).toContain("showAds={Boolean(isGlobalAdmin)}");
    // Global-admin read must stay client-side-safe: RLS-scoped own rows.
    expect(read("src/services/academy/home-academy-role.ts")).toContain('.from("user_roles")');
  });

  it("threads the flag through the shell and the mobile More sheet", () => {
    expect(shell).toContain("showAds");
    expect(sheet).toContain('showAds && <Section label="Global admin" items={GLOBAL_ADMIN_NAV}');
    // Global-administrator links stay after the Payments section in the sheet order.
    expect(sheet).toMatch(/label="Payments"[\s\S]*label="Global admin"/);
  });
});
