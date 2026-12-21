// Single source of truth for the global Settings navigation.
//
// Notifications are deliberately absent: ChessManager keeps notification
// preferences in their own dedicated area and they must not be duplicated here.
//
// Payments is deliberately absent too: it is a standalone top-level
// application page (/payment-collection) and must never be rendered inside
// Settings.

import { Building2, FlaskConical, HelpCircle, Palette, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type SettingsSection = "profile" | "organization" | "appearance" | "features" | "help";

export interface SettingsSectionDef {
  id: SettingsSection;
  label: string;
  icon: LucideIcon;
}

export const SETTINGS_SECTIONS: readonly SettingsSectionDef[] = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "organization", label: "Organization", icon: Building2 },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "features", label: "Try New Features", icon: FlaskConical },
  { id: "help", label: "Help & Support", icon: HelpCircle },
];

/** Navigation-visible sections. Settings has no hidden sections. */
export const SETTINGS_NAV_SECTIONS: readonly SettingsSectionDef[] = SETTINGS_SECTIONS;

/**
 * Organization identity (name, logo) is academy-staff administration, so it is
 * removed entirely for Arbiters — no disabled row, no lock. This is convenience
 * only: `updateOrganizationName` / `updateOrganizationLogo` and the RLS update
 * policy re-check the role on every mutation.
 */
export function settingsSectionsForRole(
  role: string | null | undefined,
): readonly SettingsSection[] {
  const all = SETTINGS_SECTIONS.map((s) => s.id);
  return role === "orbiter" ? all.filter((id) => id !== "organization") : all;
}

export const DEFAULT_SETTINGS_SECTION: SettingsSection = "profile";

export function isSettingsSection(value: unknown): value is SettingsSection {
  return SETTINGS_SECTIONS.some((section) => section.id === value);
}

/** Narrows a URL/search value to a usable section, falling back to Profile. */
export function resolveSettingsSection(
  value: unknown,
  available?: readonly SettingsSection[],
): SettingsSection {
  const list = available && available.length > 0 ? available : SETTINGS_SECTIONS.map((s) => s.id);
  if (isSettingsSection(value) && list.includes(value)) return value;
  return list[0] ?? DEFAULT_SETTINGS_SECTION;
}
