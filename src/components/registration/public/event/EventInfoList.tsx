// Mobile / tablet event information: a plain, tight vertical list of
// icon + value rows instead of the desktop bordered card. Presentation only.

import { cn } from "@/lib/utils";
import type { EventInformationRow } from "./EventInformationPanel";

export function EventInfoList({
  rows,
  className,
}: {
  rows: readonly EventInformationRow[];
  className?: string;
}) {
  if (rows.length === 0) return null;
  return (
    <section aria-label="Event information" className={className}>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.key} className="flex min-w-0 items-start gap-2.5">
            <row.icon className="text-text-muted mt-[3px] size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">
              <span className="text-text-primary block text-[13px] leading-5 font-medium break-words">
                {row.value}
              </span>
              {row.hint ? (
                <span className="text-text-secondary mt-0.5 block text-xs whitespace-pre-line">
                  {row.hint}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
