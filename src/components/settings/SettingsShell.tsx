import { useCallback, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { SettingsContent } from "./SettingsContent";
import { SettingsSidebar } from "./SettingsSidebar";
import { SettingsSignOut } from "./SettingsSignOut";
import {
  SETTINGS_NAV_SECTIONS,
  SETTINGS_SECTIONS,
  resolveSettingsSection,
  type SettingsSection,
  type SettingsSectionDef,
} from "./sections";

export interface SettingsShellProps {
  /** Section shown first, or the controlled section when `section` is passed. */
  initialSection?: SettingsSection;
  /** Controlled section — route wrappers use this together with onSectionChange. */
  section?: SettingsSection;
  onSectionChange?: (section: SettingsSection) => void;
  /** Restrict the navigation for a specific surface (defaults to all sections). */
  availableSections?: readonly SettingsSection[];
  /** Full page today; drawer/modal surfaces can render the embedded variant. */
  presentation?: "page" | "embedded";
  onSignOut?: () => void | Promise<void>;
  className?: string;
}

/**
 * The one reusable ChessManager Settings surface. It owns no routing: a route,
 * modal or drawer wrapper decides how the selected section is persisted.
 */
export function SettingsShell({
  initialSection,
  section: controlled,
  onSectionChange,
  availableSections,
  presentation = "page",
  onSignOut,
  className,
}: SettingsShellProps) {
  const validIds = useMemo(() => SETTINGS_SECTIONS.map((s) => s.id), []);
  const allowedIds = useMemo(
    () =>
      availableSections && availableSections.length > 0
        ? validIds.filter((id) => availableSections.includes(id))
        : validIds,
    [availableSections, validIds],
  );
  const navSections: readonly SettingsSectionDef[] = useMemo(
    () => SETTINGS_NAV_SECTIONS.filter((s) => allowedIds.includes(s.id)),
    [allowedIds],
  );

  const [internal, setInternal] = useState<SettingsSection>(() =>
    resolveSettingsSection(initialSection, allowedIds),
  );
  const active = resolveSettingsSection(controlled ?? internal, allowedIds);

  const change = useCallback(
    (next: SettingsSection) => {
      setInternal(next);
      onSectionChange?.(next);
    },
    [onSectionChange],
  );

  const isMobile = useIsMobile();

  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[1200px]",
        presentation === "page" ? "space-y-6" : "space-y-4",
        className,
      )}
    >
      {isMobile ? (
        <div className="space-y-6">
          <SettingsSidebar
            active={active}
            onChange={change}
            orientation="horizontal"
            sections={navSections}
          />
          <SettingsContent section={active} />
          {onSignOut && <SettingsSignOut onSignOut={onSignOut} variant="inline" />}
        </div>
      ) : (
        <div className="flex items-start gap-8">
          <SettingsSidebar
            active={active}
            onChange={change}
            sections={navSections}
            onSignOut={onSignOut}
          />
          <SettingsContent section={active} />
        </div>
      )}
    </div>
  );
}
