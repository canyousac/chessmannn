// Sticky mobile registration CTA. Hidden on desktop and whenever registration
// is unavailable; it triggers the same action as the registration card.

import { Button } from "@/components/ui/button";
import { formatDirectoryAmount } from "@/lib/registration/directory";
import { sumSelectedEntryFees, type EventTournamentOption } from "@/lib/registration/eventEntries";

export interface MobileRegistrationBarProps {
  tournaments: readonly EventTournamentOption[];
  selectedIds: readonly string[];
  acceptingSubmissions: boolean;
  onRegister: () => void;
}

export function MobileRegistrationBar({
  tournaments,
  selectedIds,
  acceptingSubmissions,
  onRegister,
}: MobileRegistrationBarProps) {
  const anySelectable = tournaments.some((option) => option.selectable);
  if (!acceptingSubmissions || !anySelectable) return null;

  const total = sumSelectedEntryFees(tournaments, selectedIds);
  const count = selectedIds.length;

  return (
    <div className="bg-background/95 fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
      <div className="min-w-0 text-sm">
        <p className="truncate font-medium">
          {count === 0 ? "No tournament selected" : `${count} selected`}
        </p>
        {count > 0 ? (
          <p className="text-muted-foreground truncate text-xs">
            {total.mixedCurrency
              ? "Fees shown per tournament"
              : total.amount > 0
                ? formatDirectoryAmount(total.amount, total.currency)
                : "Free entry"}
          </p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="register"
        size="pill"
        disabled={count === 0}
        onClick={onRegister}
        className="shrink-0"
      >
        Register Now
      </Button>
    </div>
  );
}
