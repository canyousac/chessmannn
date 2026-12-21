// Sticky registration panel for the public event page.
//
// Presentation only: every state shown here (open / closed / full / free /
// paid / selection totals) is derived from the existing engine values passed
// in by the route. Pressing the button runs the existing registration action.

import { Button } from "@/components/ui/button";
import { formatDirectoryAmount } from "@/lib/registration/directory";
import { sumSelectedEntryFees, type EventTournamentOption } from "@/lib/registration/eventEntries";

export interface RegistrationCardProps {
  tournaments: readonly EventTournamentOption[];
  selectedIds: readonly string[];
  /** False when the event registration window itself is shut. */
  acceptingSubmissions: boolean;
  closedReason?: string | null;
  onRegister: () => void;
}

export function RegistrationCard({
  tournaments,
  selectedIds,
  acceptingSubmissions,
  closedReason,
  onRegister,
}: RegistrationCardProps) {
  const selected = tournaments.filter((option) => selectedIds.includes(option.tournament_id));
  const total = sumSelectedEntryFees(tournaments, selectedIds);
  const anySelectable = tournaments.some((option) => option.selectable);
  const canRegister = acceptingSubmissions && anySelectable && selected.length > 0;

  const statusLabel = !acceptingSubmissions
    ? "Registrations are closed"
    : tournaments.length === 0
      ? "Registration unavailable"
      : anySelectable
        ? "Registration open"
        : "Full / closed";

  const price =
    selected.length === 0
      ? "—"
      : total.mixedCurrency
        ? "See each tournament"
        : total.amount > 0
          ? formatDirectoryAmount(total.amount, total.currency)
          : "Free entry";

  return (
    <aside className="rounded-lg border p-4 lg:sticky lg:top-20">
      <p className="text-muted-foreground text-xs">{statusLabel}</p>

      <p className="mt-1 text-2xl font-medium">{price}</p>
      <p className="text-muted-foreground mt-1 text-xs">
        {selected.length === 0
          ? "Select at least one tournament"
          : selected.map((option) => option.name).join(", ")}
      </p>

      {!acceptingSubmissions && closedReason ? (
        <p className="text-muted-foreground mt-3 text-sm">{closedReason}</p>
      ) : null}

      <Button type="button" className="mt-4 w-full" disabled={!canRegister} onClick={onRegister}>
        Register Now
      </Button>
      <p className="text-muted-foreground mt-2 text-[11px]">
        You fill in your details once for every selected tournament.
      </p>
    </aside>
  );
}
