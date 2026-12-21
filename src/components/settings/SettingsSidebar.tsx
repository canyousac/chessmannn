import { cn } from "@/lib/utils";
import { useOptionalOrganization } from "@/hooks/useOrganization";
import { SettingsSignOut } from "./SettingsSignOut";
import { SETTINGS_NAV_SECTIONS, type SettingsSection, type SettingsSectionDef } from "./sections";

export function SettingsSidebar({
  active,
  onChange,
  orientation = "vertical",
  sections,
  onSignOut,
}: {
  active: SettingsSection;
  onChange: (section: SettingsSection) => void;
  orientation?: "vertical" | "horizontal";
  sections?: readonly SettingsSectionDef[];
  onSignOut?: () => void | Promise<void>;
}) {
  const items = sections ?? SETTINGS_NAV_SECTIONS;
  // Orange dot while the organization is still unnamed (prompt was skipped).
  const needsName = Boolean(useOptionalOrganization()?.organization?.needsOnboarding);
  const dot = (id: SettingsSection) =>
    id === "organization" && needsName ? (
      <span
        className="size-2 shrink-0 rounded-full bg-warning"
        role="img"
        aria-label="Organization name not set"
      />
    ) : null;

  if (orientation === "horizontal") {
    return (
      <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto border-b px-1">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => onChange(item.id)}
              className={cn(
                "flex items-center gap-2 whitespace-nowrap rounded-t-lg px-3 py-3 type-subheadline transition-colors",
                isActive
                  ? "border-b-2 border-foreground text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
              {dot(item.id)}
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <aside className="sticky top-4 flex h-[calc(100dvh-6rem)] w-[240px] shrink-0 flex-col rounded-2xl border bg-card/30 p-3">
      <div className="shrink-0 px-3 py-2 type-callout font-semibold">Settings</div>
      <nav
        aria-label="Settings sections"
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto"
      >
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => onChange(item.id)}
              className={cn(
                "flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left type-subheadline transition-colors",
                isActive
                  ? "bg-muted/60 font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
              {dot(item.id)}
            </button>
          );
        })}
      </nav>
      {onSignOut && (
        <div className="mt-auto shrink-0 border-t border-border/60 pt-2">
          <SettingsSignOut onSignOut={onSignOut} />
        </div>
      )}
    </aside>
  );
}
