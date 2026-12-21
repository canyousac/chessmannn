// Phase 5.7 — presentation-only status badge for the Notification Center.
//
// Status is communicated with an icon + text label, never colour alone, and
// every colour comes from a theme token so light and dark both work.

import { cn } from "@/lib/utils";

import { STATUS_ICONS, STATUS_LABELS } from "./presentation";

const TONES: Record<string, string> = {
  sent: "bg-success/15 border-success/30 [&_svg]:text-success",
  failed: "bg-destructive/15 border-destructive/30 [&_svg]:text-destructive",
  suppressed: "bg-destructive/15 border-destructive/30 [&_svg]:text-destructive",
  pending: "bg-warning/15 border-warning/40 [&_svg]:text-warning",
  routed: "bg-warning/15 border-warning/40 [&_svg]:text-warning",
  skipped: "bg-muted border-border [&_svg]:text-muted-foreground",
};

export function NotificationStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const Icon = STATUS_ICONS[status];
  const tone = TONES[status] ?? "bg-muted border-border [&_svg]:text-muted-foreground";

  return (
    <span
      className={cn(
        "text-foreground inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 type-caption-1 font-medium capitalize",
        tone,
        className,
      )}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}
