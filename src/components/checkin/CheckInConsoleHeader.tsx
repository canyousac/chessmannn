// Phase 6.1 — check-in console header.
//
// Presentation only: the open/closed state is derived from the tournament
// status the workspace already loaded plus the desk toggle owned by the panel.
// No new status field, no timers, no invented data. The attendance counter
// reuses the existing summary (checked in / confirmed) — no new metric.

import { Lock, ScanLine, Unlock } from "lucide-react";

import { PanelNote } from "@/components/common/PanelStates";
import { Button } from "@/components/ui/button";
import { consoleSubtitle } from "@/lib/checkin/roster";
import { cn } from "@/lib/utils";

export interface CheckInConsoleHeaderProps {
  tournamentName: string | null;
  round: number | null;
  date: string | null;
  isOpen: boolean;
  /** Why the desk is closed, when it is. */
  closedReason: string | null;
  canToggle: boolean;
  onToggle: () => void;
  /** Existing attendance summary — checked in out of confirmed. */
  checkedIn: number;
  expected: number;
  /** Existing scan action, composed inline from `sm` up. */
  onStartScanning: () => void;
  scanDisabled: boolean;
}

export function CheckInConsoleHeader({
  tournamentName,
  round,
  date,
  isOpen,
  closedReason,
  canToggle,
  onToggle,
  checkedIn,
  expected,
  onStartScanning,
  scanDisabled,
}: CheckInConsoleHeaderProps) {
  const subtitle = consoleSubtitle(round, date);

  return (
    <header className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:items-center">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold tracking-tight sm:text-xl">Check-in</h2>
          {tournamentName ? (
            <p className="truncate type-caption-1 text-muted-foreground">
              {tournamentName}
              {subtitle ? ` · ${subtitle}` : ""}
            </p>
          ) : subtitle ? (
            <p className="truncate type-caption-1 text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <p
            aria-live="polite"
            aria-atomic="true"
            className="type-caption-1 text-text-secondary tabular-nums"
          >
            <span className="type-subheadline font-semibold text-foreground">{checkedIn}</span>
            <span className="mx-0.5">/</span>
            <span>{expected}</span>
            <span className="ml-1">checked in</span>
          </p>

          <span
            role="status"
            className={cn(
              "inline-flex items-center gap-1.5 type-caption-1 font-medium",
              isOpen ? "text-success" : "text-muted-foreground",
            )}
          >
            <span
              className={cn("size-1.5 rounded-full", isOpen ? "bg-success" : "bg-muted-foreground")}
              aria-hidden
            />
            {isOpen ? "Check-in open" : "Check-in closed"}
          </span>

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="hidden sm:inline-flex"
            onClick={onStartScanning}
            disabled={scanDisabled}
          >
            <ScanLine className="size-4" aria-hidden />
            Start scanning
          </Button>

          {canToggle ? (
            <Button
              type="button"
              size="sm"
              variant={isOpen ? "outline" : "default"}
              onClick={onToggle}
            >
              {isOpen ? (
                <Lock className="size-3.5" aria-hidden />
              ) : (
                <Unlock className="size-3.5" aria-hidden />
              )}
              {isOpen ? "Close check-in" : "Reopen check-in"}
            </Button>
          ) : null}
        </div>
      </div>

      {!isOpen && closedReason ? <PanelNote>{closedReason}</PanelNote> : null}
    </header>
  );
}
