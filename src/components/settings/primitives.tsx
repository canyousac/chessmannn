import type { ReactNode } from "react";

/** Strong heading + muted description used at the top of every section. */
export function SettingsSectionHeader({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div>
      <h2 className="type-title-3 font-semibold text-foreground">{title}</h2>
      {description && <p className="mt-1 type-subheadline text-muted-foreground">{description}</p>}
    </div>
  );
}

/** Label / value line inside a settings card. */
export function SettingsRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t py-3 type-subheadline first:border-t-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right">{value}</span>
    </div>
  );
}
