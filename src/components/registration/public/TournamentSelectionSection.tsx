// Tournament selection, rendered INSIDE Step 1 (Player details).
//
// Only shown for an event registration form that offers more than one eligible
// tournament. Which tournaments appear, whether one or several may be picked
// and the maximum are all organizer configuration, read through the shared
// pure engine in @/lib/registration/tournamentSelection.

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { formatDirectoryAmount } from "@/lib/registration/directory";
import type { EventTournamentOption } from "@/lib/registration/eventEntries";
import {
  describeSelectionRule,
  type TournamentSelectionConfig,
} from "@/lib/registration/tournamentSelection";

export interface TournamentSelectionSectionProps {
  tournaments: readonly EventTournamentOption[];
  selection: TournamentSelectionConfig;
  selectedIds: readonly string[];
  onToggle: (tournamentId: string) => void;
  disabled?: boolean;
  /** Shown when the participant tried to continue without a valid selection. */
  error?: string | null;
  /** Rendered as its own card (checkout page): no divider or top spacing. */
  embedded?: boolean;
  /** False when one event-level fee applies, so per-tournament prices are noise. */
  showFees?: boolean;
}

function optionMeta(option: EventTournamentOption, showFees = true): string {
  const parts: string[] = [];
  if (showFees && option.entry_fee > 0) {
    parts.push(formatDirectoryAmount(option.entry_fee, option.currency));
  }
  if (!option.selectable) parts.push(option.reason);
  else if (option.selectability === "waitlist") parts.push(option.reason);
  else if (option.availableSeats !== null) parts.push(`${option.availableSeats} seats left`);
  return parts.join(" · ");
}

export function TournamentSelectionSection({
  tournaments,
  selection,
  selectedIds,
  onToggle,
  disabled = false,
  error = null,
  embedded = false,
  showFees = true,
}: TournamentSelectionSectionProps) {
  const single = selection.mode === "single";
  const selected = new Set(selectedIds);
  const atMax =
    selection.maxSelections !== null && selectedIds.length >= selection.maxSelections && !single;

  return (
    <section
      aria-labelledby="tournament-selection"
      className={embedded ? "reference-selection" : "mt-5 border-t pt-5"}
    >
      <h3 id="tournament-selection" className={embedded ? "ct" : "text-base font-medium"}>
        Tournament selection
      </h3>
      <p className={embedded ? "sub" : "text-muted-foreground mt-1 text-xs"}>
        Which tournament{single ? "" : "(s)"} would you like to register for?{" "}
        {describeSelectionRule(selection)}
      </p>

      {single ? (
        <RadioGroup
          className={embedded ? "opts" : "mt-3 gap-2"}
          value={selectedIds[0] ?? ""}
          onValueChange={(value) => onToggle(value)}
          disabled={disabled}
        >
          {tournaments.map((option) => (
            <div
              key={option.tournament_id}
              data-checked={selectedIds[0] === option.tournament_id}
              className={
                embedded ? "opt" : "cm-toption flex items-start gap-3 rounded-lg border p-3"
              }
            >
              <RadioGroupItem
                id={`tournament-${option.tournament_id}`}
                value={option.tournament_id}
                disabled={disabled || !option.selectable}
                className={embedded ? "cb" : "mt-0.5"}
              />
              <Label
                htmlFor={`tournament-${option.tournament_id}`}
                className={
                  embedded
                    ? "flex-1 cursor-pointer"
                    : "flex-1 cursor-pointer flex-col items-start gap-0.5 font-normal"
                }
              >
                <span className={embedded ? "option-name" : "block w-full text-sm font-medium"}>
                  {option.name}
                </span>
                <span
                  className={
                    embedded ? "option-meta" : "text-muted-foreground block w-full text-xs"
                  }
                >
                  {optionMeta(option, showFees)}
                </span>
              </Label>
            </div>
          ))}
        </RadioGroup>
      ) : (
        <div className={embedded ? "opts" : "mt-3 space-y-2"}>
          {tournaments.map((option) => {
            const checked = selected.has(option.tournament_id);
            return (
              <div
                key={option.tournament_id}
                data-checked={checked}
                className={
                  embedded ? "opt" : "cm-toption flex items-start gap-3 rounded-lg border p-3"
                }
              >
                <Checkbox
                  id={`tournament-${option.tournament_id}`}
                  checked={checked}
                  disabled={disabled || !option.selectable || (atMax && !checked)}
                  onCheckedChange={() => onToggle(option.tournament_id)}
                  className={embedded ? "cb sq" : "mt-0.5"}
                />
                <Label
                  htmlFor={`tournament-${option.tournament_id}`}
                  className={
                    embedded
                      ? "flex-1 cursor-pointer"
                      : "flex-1 cursor-pointer flex-col items-start gap-0.5 font-normal"
                  }
                >
                  <span className={embedded ? "option-name" : "block w-full text-sm font-medium"}>
                    {option.name}
                  </span>
                  <span
                    className={
                      embedded ? "option-meta" : "text-muted-foreground block w-full text-xs"
                    }
                  >
                    {optionMeta(option, showFees)}
                  </span>
                </Label>
              </div>
            );
          })}
        </div>
      )}

      {atMax ? (
        <p className="text-muted-foreground mt-2 text-xs">
          You have selected the maximum of {selection.maxSelections} tournaments.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive mt-2 text-sm">
          {error}
        </p>
      ) : null}
    </section>
  );
}
