// Tournament card used on the public event registration page.
//
// Presentation only: eligibility, fees and availability are decided upstream
// (the registration engine / server) and handed to this component as text.

import { ArrowRight, CalendarDays, Users } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface EventTournamentCardProps {
  name: string;
  /** Formatted registration window / tournament dates, when known. */
  dates?: string | null;
  /** Entry fee or prize line, when known. */
  fee?: string | null;
  /** Time control / format, when known. */
  format?: string | null;
  /** Player count / seats, when known. */
  players?: string | null;
  /** Availability chip, e.g. "Open", "Waiting list", "Full". */
  statusLabel: string;
  /** Short explanation of the availability state. */
  statusReason?: string | null;
  /** Dark cards alternate with light ones for visual rhythm. */
  dark?: boolean;
  selected?: boolean;
  registerLabel: string;
  registerDisabled?: boolean;
  onRegister?: () => void;
  /** Renders instead of the button when registering means following a link. */
  registerSlot?: ReactNode;
  onDetails?: () => void;
}

export function EventTournamentCard({
  name,
  dates,
  fee,
  format,
  players,
  statusLabel,
  statusReason,
  dark = false,
  selected = false,
  registerLabel,
  registerDisabled = false,
  onRegister,
  registerSlot,
  onDetails,
}: EventTournamentCardProps) {
  const muted = dark ? "text-surface-dark-foreground/75" : "text-muted-foreground";

  return (
    <article
      className={cn(
        "flex h-full flex-col gap-5 rounded-3xl p-6 shadow-[var(--shadow-card)] transition-transform duration-300 hover:-translate-y-2",
        dark ? "bg-surface-dark text-surface-dark-foreground" : "bg-card text-card-foreground",
        selected && "ring-register ring-2",
      )}
    >
      <div className="flex items-start justify-end gap-3">
        <span
          className={cn(
            "rounded-full px-3 py-1 text-xs font-medium",
            dark ? "bg-surface-dark-foreground/10" : "bg-muted text-muted-foreground",
          )}
        >
          {statusLabel}
        </span>
      </div>

      <div className="space-y-1">
        <h3 className="text-xl leading-tight font-medium">{name}</h3>
        {dates ? (
          <p className={cn("inline-flex items-center gap-1.5 text-sm", muted)}>
            <CalendarDays className="size-3.5" aria-hidden />
            {dates}
          </p>
        ) : null}
        {fee ? <p className={cn("text-sm", muted)}>{fee}</p> : null}
      </div>

      {format || players ? (
        <div className={cn("flex flex-wrap items-center gap-4 text-xs font-medium", muted)}>
          {format ? <span>{format}</span> : null}
          {players ? (
            <span className="inline-flex items-center gap-1">
              <Users className="size-3.5" aria-hidden />
              {players}
            </span>
          ) : null}
        </div>
      ) : null}

      {statusReason ? <p className={cn("text-xs", muted)}>{statusReason}</p> : null}

      <div className="mt-auto flex items-center gap-2">
        {onDetails ? (
          <Button
            type="button"
            variant="action"
            size="round"
            aria-label={`View ${name} details`}
            onClick={onDetails}
          >
            <ArrowRight />
          </Button>
        ) : null}
        {registerSlot ?? (
          <Button
            type="button"
            variant={dark ? "registerGold" : "register"}
            size="pill"
            disabled={registerDisabled}
            onClick={onRegister}
          >
            {registerLabel}
          </Button>
        )}
      </div>
    </article>
  );
}
