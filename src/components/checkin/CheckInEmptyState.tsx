// Phase 6.0 Sprint 1 — empty / no-match states for the check-in desk.
//
// Sprint 3 distinguishes three dead ends so the organizer always knows why the
// table is blank: no registrations, nobody eligible yet, or no search match.
// Presentation now uses the shared `PanelEmpty` treatment; every copy variant
// and every action is unchanged.

import { QrCode, Search } from "lucide-react";

import { PanelEmpty } from "@/components/common/PanelStates";
import { Button } from "@/components/ui/button";

export type CheckInEmptyReason = "no_registrations" | "no_confirmed" | "no_matches";

export interface CheckInEmptyStateProps {
  /** `true` when the tournament has no registrations at all. */
  isEmpty: boolean;
  /** `true` when there are registrations but none are confirmed yet. */
  hasNoConfirmed?: boolean;
  /** The live search term, when one is active. */
  search?: string;
  onSearch: () => void;
  onScan: () => void;
  onReset?: () => void;
}

export function CheckInEmptyState({
  isEmpty,
  hasNoConfirmed = false,
  search = "",
  onSearch,
  onScan,
  onReset,
}: CheckInEmptyStateProps) {
  if (isEmpty) {
    return (
      <PanelEmpty
        title="No registrations yet"
        description="Once players register for this tournament they will appear here, ready to be checked in on tournament day."
      />
    );
  }

  if (hasNoConfirmed && search.trim() === "") {
    return (
      <PanelEmpty
        title="No confirmed players yet"
        description="Registrations are still awaiting approval or payment. Approve them from the Registrations tab and they will become checkable here."
      />
    );
  }

  const searching = search.trim() !== "";

  return (
    <PanelEmpty
      title={searching ? `No players match “${search.trim()}”` : "No players match this view"}
      description="Scan a player's QR pass or search by name, parent name, registration number, phone or FIDE ID to find them."
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 sm:min-h-9"
            onClick={onScan}
          >
            <QrCode className="size-4" aria-hidden />
            Scan QR
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11 sm:min-h-9"
            onClick={onSearch}
          >
            <Search className="size-4" aria-hidden />
            Search player
          </Button>
          {searching && onReset ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11 sm:min-h-9"
              onClick={onReset}
            >
              Clear search
            </Button>
          ) : null}
        </div>
      }
    />
  );
}
