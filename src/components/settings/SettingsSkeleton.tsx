import { Skeleton } from "@/components/ui/skeleton";
import type { SettingsSection } from "./sections";

/**
 * Section-shaped placeholders for the Settings content panel. They belong to
 * the reusable Settings architecture (not the /settings route) so every future
 * surface — modal, drawer, panel — gets the same loading behaviour.
 */
function Header() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-4 w-64" />
    </div>
  );
}

function Rows({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-40" />
        </div>
      ))}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="space-y-5 rounded-2xl border bg-card p-4 sm:p-6">{children}</div>;
}

export function SettingsSectionSkeleton({ section }: { section: SettingsSection }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      data-testid={`settings-skeleton-${section}`}
      className="space-y-6"
    >
      <span className="sr-only">Loading settings section</span>
      <Header />

      {section === "profile" && (
        <Card>
          <div className="flex items-center gap-4">
            <Skeleton className="h-14 w-14 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-44" />
            </div>
          </div>
          <Rows count={5} />
        </Card>
      )}

      {section === "organization" && (
        <Card>
          <Skeleton className="h-4 w-36" />
          <div className="flex items-center gap-4">
            <Skeleton className="h-20 w-20 rounded-2xl" />
            <div className="flex gap-2">
              <Skeleton className="h-9 w-24 rounded-xl" />
              <Skeleton className="h-9 w-20 rounded-xl" />
            </div>
          </div>
          <Skeleton className="h-4 w-32" />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Skeleton className="h-10 flex-1 rounded-xl" />
            <Skeleton className="h-10 w-20 rounded-xl" />
          </div>
        </Card>
      )}

      {section === "appearance" && (
        <Card>
          <Skeleton className="h-4 w-20" />
          <Rows count={3} />
        </Card>
      )}

      {section === "help" && (
        <div className="space-y-3">
          <Rows count={4} />
        </div>
      )}
    </div>
  );
}
