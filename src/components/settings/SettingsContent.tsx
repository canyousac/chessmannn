import { Suspense, lazy } from "react";
import { SettingsSectionSkeleton } from "./SettingsSkeleton";
import type { SettingsSection } from "./sections";

// Sections are code-split: switching sections loads only what is needed and,
// once a section module has resolved, React caches it so returning to it never
// shows the skeleton again. No extra caching layer is introduced.
const ProfileSettings = lazy(() =>
  import("./sections/ProfileSettings").then((m) => ({ default: m.ProfileSettings })),
);
const OrganizationSettings = lazy(() =>
  import("./sections/OrganizationSettings").then((m) => ({ default: m.OrganizationSettings })),
);
const AppearanceSettings = lazy(() =>
  import("./sections/AppearanceSettings").then((m) => ({ default: m.AppearanceSettings })),
);
const HelpSettings = lazy(() =>
  import("./sections/HelpSettings").then((m) => ({ default: m.HelpSettings })),
);
const TryNewFeaturesSettings = lazy(() =>
  import("./sections/TryNewFeaturesSettings").then((m) => ({
    default: m.TryNewFeaturesSettings,
  })),
);

const COMPONENTS: Record<SettingsSection, React.ComponentType> = {
  profile: ProfileSettings,
  organization: OrganizationSettings,
  appearance: AppearanceSettings,
  features: TryNewFeaturesSettings,
  help: HelpSettings,
};

export function SettingsContent({ section }: { section: SettingsSection }) {
  const Section = COMPONENTS[section];
  return (
    <div className="min-w-0 flex-1" data-testid="settings-content">
      <Suspense fallback={<SettingsSectionSkeleton section={section} />}>
        <Section />
      </Suspense>
    </div>
  );
}
