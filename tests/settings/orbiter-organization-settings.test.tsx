// @vitest-environment jsdom
/**
 * Organization settings are academy-staff administration.
 *
 * Owners/admins keep the current four-section Settings navigation; Arbiters see
 * Profile / Appearance / Help & Support only, and the organization mutations
 * refuse them on the server as well.
 */

import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";

afterEach(() => cleanup());

import {
  SETTINGS_SECTIONS,
  resolveSettingsSection,
  settingsSectionsForRole,
} from "@/components/settings/sections";
import { SettingsSidebar } from "@/components/settings/SettingsSidebar";

const ORG_FUNCTIONS = readFileSync("src/services/organization/organizations.functions.ts", "utf8");
const SETTINGS_ROUTE = readFileSync("src/routes/_authenticated/settings.tsx", "utf8");

describe("settings sections by role", () => {
  it("keeps Organization for owner and admin", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(settingsSectionsForRole(role)).toEqual([
        "profile",
        "organization",
        "appearance",
        "help",
      ]);
    }
  });

  it("removes Organization entirely for arbiters", () => {
    const sections = settingsSectionsForRole("orbiter");
    expect(sections).toEqual(["profile", "appearance", "help"]);
    expect(sections).not.toContain("organization");
  });

  it("leaves the other sections untouched", () => {
    expect(SETTINGS_SECTIONS.map((s) => s.id)).toEqual([
      "profile",
      "organization",
      "appearance",
      "help",
    ]);
  });

  it("falls back to Profile when an orbiter requests ?section=organization", () => {
    const allowed = settingsSectionsForRole("orbiter");
    expect(resolveSettingsSection("organization", allowed)).toBe("profile");
    expect(resolveSettingsSection("appearance", allowed)).toBe("appearance");
  });

  it("still resolves organization for staff", () => {
    expect(resolveSettingsSection("organization", settingsSectionsForRole("owner"))).toBe(
      "organization",
    );
  });
});

describe("settings sidebar rendering", () => {
  const defs = (role: string) =>
    SETTINGS_SECTIONS.filter((s) => settingsSectionsForRole(role).includes(s.id));

  it("renders Organization for an admin", () => {
    render(<SettingsSidebar active="profile" onChange={() => {}} sections={defs("admin")} />);
    expect(screen.getByText("Organization")).toBeTruthy();
  });

  it("renders no Organization row and no placeholder for an orbiter", () => {
    render(<SettingsSidebar active="profile" onChange={() => {}} sections={defs("orbiter")} />);
    expect(screen.queryByText("Organization")).toBeNull();
    const labels = screen.getAllByRole("button").map((b) => b.textContent?.trim());
    expect(labels).toEqual(["Profile", "Appearance", "Help & Support"]);
  });
});

describe("server-side protection", () => {
  it("guards both organization mutations, not just the navigation", () => {
    expect(ORG_FUNCTIONS).toContain("function assertOrganizationAdmin");
    const guards = ORG_FUNCTIONS.match(/assertOrganizationAdmin\(current\)/g) ?? [];
    expect(guards.length).toBe(2);
  });

  it("guards the rename handler before the update", () => {
    const rename = ORG_FUNCTIONS.slice(
      ORG_FUNCTIONS.indexOf("export const updateOrganizationName"),
    );
    const body = rename.slice(0, rename.indexOf("export const updateOrganizationLogo"));
    expect(body.indexOf("assertOrganizationAdmin(current)")).toBeLessThan(
      body.indexOf(".update({ name: data.name })"),
    );
  });

  it("guards the logo handler before the update", () => {
    const logo = ORG_FUNCTIONS.slice(ORG_FUNCTIONS.indexOf("export const updateOrganizationLogo"));
    expect(logo.indexOf("assertOrganizationAdmin(current)")).toBeLessThan(
      logo.indexOf(".update({ logo_url: data.logoUrl })"),
    );
  });

  it("denies with the existing permission error, not a new system", () => {
    expect(ORG_FUNCTIONS).toContain("USER_ERRORS.permission");
    expect(ORG_FUNCTIONS).toContain("isAcademyAdmin");
  });
});

describe("settings route wiring", () => {
  it("derives the available sections from the existing workspace access hook", () => {
    expect(SETTINGS_ROUTE).toContain("useWorkspaceAccess");
    expect(SETTINGS_ROUTE).toContain("settingsSectionsForRole(access.role)");
    expect(SETTINGS_ROUTE).toContain("availableSections={availableSections}");
  });
});
