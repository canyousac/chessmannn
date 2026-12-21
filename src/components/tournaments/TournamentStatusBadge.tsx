/**
 * The single chip that reports a tournament's organizer-facing status.
 *
 * Every surface (tournaments list, event sections, tournament detail, table)
 * renders this component so the wording can never disagree between views.
 * The rule itself lives in `@/lib/tournaments/display-status`.
 */

import { cn } from "@/lib/utils";
import {
  getTournamentDisplayBadge,
  type TournamentDisplayFacts,
} from "@/lib/tournaments/display-status";

const TONE_CLASS = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  neutral: "bg-surface-2 text-text-secondary",
  muted: "bg-surface-2 text-text-muted",
} as const;

/** Filled dot colour per tone; semantic tokens only. */
const DOT_CLASS = {
  success: "bg-success",
  warning: "bg-warning",
  neutral: "bg-text-secondary",
  muted: "bg-text-muted",
} as const;

export function TournamentStatusBadge({
  tournament,
  className,
}: {
  tournament: TournamentDisplayFacts;
  className?: string;
}) {
  const { status, label, tone, live } = getTournamentDisplayBadge(tournament);
  return (
    <span
      data-tournament-status={status}
      data-tone={tone}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 type-caption-1 font-medium",
        TONE_CLASS[tone],
        className,
      )}
    >
      <span
        data-status-dot={status}
        aria-hidden="true"
        className={cn(
          "h-2 w-2 shrink-0 rounded-full",
          status === "offline" ? "border border-text-muted bg-transparent" : DOT_CLASS[tone],
          live && "status-dot-live",
        )}
      />
      {label}
    </span>
  );
}
