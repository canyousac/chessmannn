// Scannable key-information area for the public event page.
//
// Presentation only: every row is supplied by the caller from real event data
// and rows without a value are never rendered (no invented placeholders).

import type { LucideIcon } from "lucide-react";

export interface EventKeyInfoItem {
  icon: LucideIcon;
  label: string;
  value: string;
}

export function EventKeyInfo({ items }: { items: readonly EventKeyInfoItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="event-organizer" className="space-y-3">
      <h2 id="event-organizer" className="text-base font-medium">
        Organizer &amp; contact
      </h2>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <li key={`${item.label}-${item.value}`} className="flex min-w-0 items-start gap-2.5">
            <item.icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="min-w-0">
              <span className="text-muted-foreground block text-xs">{item.label}</span>
              <span className="block text-sm font-medium">{item.value}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
