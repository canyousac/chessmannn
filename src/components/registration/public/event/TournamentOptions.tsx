// Compact, booking-oriented tournament ("ticket") options.
//
// Presentation only: selectability, seats and fees come from the existing pure
// engine in @/lib/registration/eventEntries, which the SQL write path mirrors.

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDirectoryAmount } from "@/lib/registration/directory";
import type {
  EventTournamentOption,
  EventTournamentSelectability,
} from "@/lib/registration/eventEntries";

const STATUS_LABEL: Readonly<Record<EventTournamentSelectability, string>> = {
  open: "Open",
  waitlist: "Waiting list",
  not_open_yet: "Not open yet",
  closed: "Closed",
  full: "Full",
};

export interface TournamentOptionsProps {
  tournaments: readonly EventTournamentOption[];
  selectedIds: readonly string[];
  onToggle: (tournamentId: string) => void;
  disabled?: boolean;
  /** Organizer's selection rule, e.g. "Choose up to 2 tournaments." */
  rule?: string | null;
  /** Shown when the current selection does not satisfy the rule. */
  notice?: string | null;
}

export function TournamentOptions({
  tournaments,
  selectedIds,
  onToggle,
  disabled = false,
  rule = null,
  notice = null,
}: TournamentOptionsProps) {
  const selected = new Set(selectedIds);

  return (
    <section aria-labelledby="available-tournaments" className="space-y-2.5">
      <h2
        id="available-tournaments"
        className="text-text-primary scroll-mt-24 text-[15px] font-medium sm:text-base"
      >
        Available tournaments
      </h2>

      {rule ? <p className="text-text-secondary text-[13px]">{rule}</p> : null}
      {notice ? <p className="text-text-warning text-[13px]">{notice}</p> : null}

      {tournaments.length === 0 ? (
        <p className="text-text-secondary border-hairline rounded-xl border p-4 text-[13px]">
          No tournament of this event is open for registration right now.
        </p>
      ) : (
        <ul className="grid gap-2.5 desk:grid-cols-2">
          {tournaments.map((option) => {
            const isSelected = selected.has(option.tournament_id);
            const seats =
              option.availableSeats !== null
                ? `${option.availableSeats} of ${option.capacity} places left`
                : option.consumed > 0
                  ? `${option.consumed} registered`
                  : null;
            const open = option.selectability === "open";
            return (
              <li
                key={option.tournament_id}
                className={cn(
                  "border-hairline bg-surface-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3.5 py-3",
                  isSelected && "border-text-accent/50 bg-fill-ghost-selected",
                )}
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-text-primary truncate text-[15px] font-medium">
                    {option.name}
                  </p>
                  <p className="text-text-secondary text-[13px]">
                    {option.entry_fee > 0
                      ? formatDirectoryAmount(option.entry_fee, option.currency)
                      : "Free entry"}
                  </p>
                  <p
                    className={cn(
                      "truncate text-xs",
                      open ? "text-text-success" : "text-text-warning",
                    )}
                  >
                    {open
                      ? (seats ?? STATUS_LABEL[option.selectability])
                      : STATUS_LABEL[option.selectability]}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={disabled || !option.selectable}
                  aria-pressed={isSelected}
                  onClick={() => onToggle(option.tournament_id)}
                  className={cn(
                    "h-9 shrink-0 rounded-lg px-4 text-[13px] font-medium",
                    isSelected
                      ? "bg-bg-accent text-text-accent hover:bg-bg-accent/80"
                      : "bg-foreground text-background hover:bg-foreground/90",
                  )}
                >
                  {isSelected ? "Selected" : "Register"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
