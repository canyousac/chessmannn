// Phase 3 — tournament selection for event-level registration.
//
// Presentation only. Which rows may be picked, why a row is blocked and what
// the selection costs all come from the pure engine in
// @/lib/registration/eventEntries, which the SQL write path mirrors.

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EventTournamentCard } from "@/components/registration/public/EventTournamentCard";
import { formatDirectoryAmount } from "@/lib/registration/directory";
import {
  sumSelectedEntryFees,
  type EventTournamentOption,
  type EventTournamentSelectability,
} from "@/lib/registration/eventEntries";

const BADGE_LABEL: Readonly<Record<EventTournamentSelectability, string>> = {
  open: "Open",
  waitlist: "Waiting list",
  not_open_yet: "Not open yet",
  closed: "Closed",
  full: "Full",
};

export interface TournamentSelectionStepProps {
  tournaments: readonly EventTournamentOption[];
  selectedIds: readonly string[];
  onToggle: (tournamentId: string) => void;
  onNext: () => void;
  disabled?: boolean;
  /**
   * Render the built-in selection/Continue footer. The event landing page owns
   * that affordance itself (registration card + sticky mobile bar).
   */
  showSummary?: boolean;
}

export function TournamentSelectionStep({
  tournaments,
  selectedIds,
  onToggle,
  onNext,
  disabled = false,
  showSummary = true,
}: TournamentSelectionStepProps) {
  const selected = new Set(selectedIds);
  const total = sumSelectedEntryFees(tournaments, selectedIds);
  const canContinue = !disabled && selected.size > 0;

  return (
    <section className="space-y-6 pb-28 sm:pb-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-2xl font-medium tracking-tight">Available Tournaments</h2>
          <p className="text-muted-foreground text-sm">
            Select every tournament of this event you want to enter. You only fill in your details
            once.
          </p>
        </div>
      </div>

      {tournaments.length === 0 ? (
        <Card className="rounded-3xl">
          <CardContent className="text-muted-foreground p-6 text-sm">
            No tournament of this event is open for registration right now.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {tournaments.map((option, index) => {
            const isSelected = selected.has(option.tournament_id);
            return (
              <EventTournamentCard
                key={option.tournament_id}
                name={option.name}
                dark={index % 2 === 1}
                dates={formatWindow(option.opens_at, option.closes_at)}
                fee={
                  option.entry_fee > 0
                    ? `Entry fee: ${formatDirectoryAmount(option.entry_fee, option.currency)}`
                    : "Free entry"
                }
                players={
                  option.availableSeats !== null
                    ? `${option.availableSeats} of ${option.capacity} places left`
                    : option.consumed > 0
                      ? `${option.consumed} registered`
                      : null
                }
                statusLabel={BADGE_LABEL[option.selectability]}
                statusReason={option.reason}
                selected={isSelected}
                registerLabel={isSelected ? "Selected" : "Register"}
                registerDisabled={disabled || !option.selectable}
                onRegister={() => onToggle(option.tournament_id)}
                onDetails={() =>
                  toast.info(option.name, {
                    description: [
                      option.entry_fee > 0
                        ? `Entry fee ${formatDirectoryAmount(option.entry_fee, option.currency)}`
                        : "Free entry",
                      option.reason,
                    ].join(" · "),
                  })
                }
              />
            );
          })}
        </div>
      )}

      {showSummary ? (
        <div className="bg-background/95 fixed inset-x-0 bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:z-auto sm:rounded-3xl sm:border sm:p-4 sm:backdrop-blur-none">
          <div className="text-sm">
            <p className="font-medium">
              {selected.size === 0
                ? "No tournament selected"
                : `${selected.size} tournament${selected.size === 1 ? "" : "s"} selected`}
            </p>
            {selected.size > 0 ? (
              <p className="text-muted-foreground text-xs">
                {total.mixedCurrency
                  ? "Entry fees are shown per tournament."
                  : total.amount > 0
                    ? `Total entry fee ${formatDirectoryAmount(total.amount, total.currency)}`
                    : "No entry fee"}
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="register"
            size="pill"
            onClick={onNext}
            disabled={!canContinue}
          >
            Continue
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** Date-only rendering keeps SSR and client output identical (no locale drift). */
function formatWindowDate(value: string): string {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value;
  return new Date(parsed).toISOString().slice(0, 10);
}

function formatWindow(opensAt: string | null, closesAt: string | null): string | null {
  if (opensAt && closesAt) return `${formatWindowDate(opensAt)} – ${formatWindowDate(closesAt)}`;
  if (opensAt) return `Opens ${formatWindowDate(opensAt)}`;
  if (closesAt) return `Closes ${formatWindowDate(closesAt)}`;
  return null;
}
