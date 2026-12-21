// Phase 6.1 — the Check-in Console.
//
// Composition only: state comes from `useTournamentCheckIn`, derivations from
// the pure attendance/roster domains. Registration, payment, scanning and
// pairing flows are untouched — this console reads and drives them.

import { useEffect, useMemo, useRef, useState } from "react";
import { toastError } from "@/lib/errors/toast";
import { toast } from "sonner";

import { CheckInBulkBar } from "@/components/checkin/CheckInBulkBar";
import { CheckInBulkDialog } from "@/components/checkin/CheckInBulkDialog";
import { CheckInConsoleHeader } from "@/components/checkin/CheckInConsoleHeader";
import { CheckInDetailsDialog } from "@/components/checkin/CheckInDetailsDialog";
import { CheckInEmptyState } from "@/components/checkin/CheckInEmptyState";
import { CheckInFilters } from "@/components/checkin/CheckInFilters";
import { CheckInManualDialog } from "@/components/checkin/CheckInManualDialog";
import { CheckInPagination } from "@/components/checkin/CheckInPagination";
import { CheckInQuickActions } from "@/components/checkin/CheckInQuickActions";
import { CheckInScannerDialog } from "@/components/checkin/CheckInScannerDialog";
import { CheckInStatusTabs } from "@/components/checkin/CheckInStatusTabs";
import { CheckInTable } from "@/components/checkin/CheckInTable";
import { PanelError, PanelTableSkeleton } from "@/components/common/PanelStates";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useTournamentCheckIn } from "@/hooks/useTournamentCheckIn";
import type { AttendanceRow } from "@/lib/checkin/attendance";
import { bulkSummaryMessage } from "@/lib/checkin/bulk";
import { paginate, sortRoster, statusTabs, type RosterSort } from "@/lib/checkin/roster";

export interface CheckInPanelProps {
  tournamentId: string | undefined;
  /** Desk context for the header — read-only, from the tournament already loaded. */
  tournamentName?: string | null;
  round?: number | null;
  date?: string | null;
  /** Tournament lifecycle status; finished/archived closes the desk. */
  tournamentStatus?: string | null;
}

export function CheckInPanel({
  tournamentId,
  tournamentName = null,
  round = null,
  date = null,
  tournamentStatus = null,
}: CheckInPanelProps) {
  const {
    isLoading,
    error,
    rows,
    visibleRows,
    summary,
    sections,
    categories,
    query,
    searchInput,
    setSearchInput,
    setQuery,
    resetQuery,
    isEmpty,
    hasNoConfirmed,
    scanPass,
    previewRegistration,
    checkInPlayer,
    isValidatingScan,
    isCheckingIn,
    selectedIds,
    toggleSelected,
    toggleAllVisible,
    clearSelection,
    selectableVisibleIds,
    bulkPlan,
    runBulkCheckIn,
    isBulkCheckingIn,
    bulkResults,
    clearBulkResults,
    undoCheckIn,
    isUndoing,
  } = useTournamentCheckIn(tournamentId);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualRow, setManualRow] = useState<AttendanceRow | null>(null);
  const [detailsRow, setDetailsRow] = useState<AttendanceRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [sort, setSort] = useState<RosterSort>("name");
  const [page, setPage] = useState(1);
  const [deskClosed, setDeskClosed] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  // The tournament lifecycle is authoritative; the desk toggle can only close
  // an already-open desk for this session. No new backend state is invented.
  const lifecycleClosed = tournamentStatus === "finished" || tournamentStatus === "archived";
  const isOpen = !lifecycleClosed && !deskClosed;
  const closedReason = lifecycleClosed
    ? "Tournament is no longer accepting arrivals"
    : deskClosed
      ? "Closed at this desk"
      : null;

  const tabs = useMemo(() => statusTabs(rows), [rows]);
  const sortedRows = useMemo(() => sortRoster(visibleRows, sort), [visibleRows, sort]);
  const pageData = useMemo(() => paginate(sortedRows, page), [sortedRows, page]);

  // Desktop-only convenience: put the caret in the existing search input when
  // the desk first opens. Never on touch/narrow viewports (avoids popping the
  // on-screen keyboard) and never when something else already has focus.
  const didAutofocus = useRef(false);
  useEffect(() => {
    if (didAutofocus.current || isLoading || error) return;
    if (typeof window === "undefined") return;
    const desktop = window.matchMedia?.("(min-width: 1024px) and (pointer: fine)")?.matches;
    if (!desktop) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    didAutofocus.current = true;
    document.getElementById("checkin-search")?.focus();
  }, [error, isLoading]);

  const focusSearch = () => {
    const input = document.getElementById("checkin-search");
    if (!input) return;
    input.scrollIntoView({ behavior: "smooth", block: "center" });
    (input as HTMLInputElement).focus();
  };

  // Success feedback is the row state plus the header counter — no per-player
  // success toast. Errors still surface.
  const notify = (outcome: Awaited<ReturnType<typeof checkInPlayer>>) => {
    if (outcome.kind === "error") toastError(outcome);
    return outcome;
  };

  const handleCheckIn = async (registrationId: string) =>
    notify(await checkInPlayer(registrationId));

  const handleManualCheckIn = async (registrationId: string) =>
    notify(await checkInPlayer(registrationId, "manual"));

  const openBulk = () => {
    clearBulkResults();
    setBulkOpen(true);
  };

  const handleBulkCheckIn = async () => {
    const summary = await runBulkCheckIn();
    if (summary.checkedIn > 0) toast.success(bulkSummaryMessage(summary));
    else toast.error(bulkSummaryMessage(summary));
  };

  const handleUndo = async (registrationId: string) => {
    const outcome = await undoCheckIn(registrationId);
    if (outcome.kind === "error") toastError(outcome);
    else {
      toast.success(`Check-in for ${outcome.player.full_name} undone`);
      setDetailsRow(null);
    }
  };

  return (
    <section aria-label="Tournament check-in">
      <div>
        <CheckInConsoleHeader
          tournamentName={tournamentName}
          round={round}
          date={date}
          isOpen={isOpen}
          closedReason={closedReason}
          canToggle={!lifecycleClosed && Boolean(tournamentId)}
          onToggle={() => (isOpen ? setConfirmClose(true) : setDeskClosed(false))}
          checkedIn={summary.checkedIn}
          expected={summary.confirmed}
          onStartScanning={() => setScannerOpen(true)}
          scanDisabled={!tournamentId || !isOpen}
        />

        {/* Below `sm` the scan action stays a prominent bar; from `sm` up it is
            composed into the header action row instead. */}
        <div className="mt-4 sm:hidden">
          <CheckInQuickActions
            onStartScanning={() => setScannerOpen(true)}
            scanDisabled={!tournamentId || !isOpen}
          />
        </div>

        <div className="mt-4">
          <CheckInStatusTabs
            tabs={tabs}
            active={query.filter}
            onChange={(filter) => {
              setQuery({ filter });
              setPage(1);
            }}
          />
        </div>

        <div className="mt-3">
          <CheckInFilters
            query={query}
            searchInput={searchInput}
            onSearchChange={(value) => {
              setSearchInput(value);
              setPage(1);
            }}
            sections={sections}
            categories={categories}
            onChange={(patch) => {
              setQuery(patch);
              setPage(1);
            }}
            onReset={() => {
              resetQuery();
              setPage(1);
            }}
            sort={sort}
            onSortChange={(next) => {
              setSort(next);
              setPage(1);
            }}
          />
        </div>

        {error ? (
          <div className="mt-3">
            <PanelError message={`We couldn't load the check-in list. ${error.message}`} />
          </div>
        ) : isLoading ? (
          <PanelTableSkeleton className="mt-3" rows={6} columns={5} label="Loading check-in list" />
        ) : pageData.items.length === 0 ? (
          <div className="mt-3">
            <CheckInEmptyState
              isEmpty={isEmpty}
              hasNoConfirmed={hasNoConfirmed}
              search={query.search}
              onSearch={focusSearch}
              onScan={() => setScannerOpen(true)}
              onReset={() => {
                resetQuery();
                setPage(1);
              }}
            />
          </div>
        ) : (
          <div className="mt-3 overflow-hidden rounded-lg border border-hairline">
            <CheckInTable
              rows={pageData.items}
              startIndex={pageData.from}
              selectedIds={selectedIds}
              onToggleSelected={toggleSelected}
              onToggleAllVisible={toggleAllVisible}
              selectableVisibleIds={selectableVisibleIds}
              onCheckIn={setManualRow}
              onViewDetails={setDetailsRow}
              checkInDisabled={!isOpen}
            />
            <CheckInPagination
              page={pageData.page}
              pageCount={pageData.pageCount}
              from={pageData.from}
              to={pageData.to}
              total={pageData.total}
              onPageChange={setPage}
            />
          </div>
        )}

        <CheckInBulkBar
          plan={bulkPlan}
          onCheckIn={openBulk}
          onClear={clearSelection}
          isBusy={isBulkCheckingIn}
        />
      </div>

      <CheckInScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        isValidating={isValidatingScan}
        isSubmitting={isCheckingIn}
        onScan={scanPass}
        onConfirm={handleCheckIn}
      />

      <CheckInManualDialog
        row={manualRow}
        onOpenChange={(open) => {
          if (!open) setManualRow(null);
        }}
        isValidating={isValidatingScan}
        isSubmitting={isCheckingIn}
        onPreview={previewRegistration}
        onConfirm={handleManualCheckIn}
      />

      <CheckInBulkDialog
        open={bulkOpen}
        onOpenChange={(open) => {
          setBulkOpen(open);
          if (!open) clearBulkResults();
        }}
        plan={bulkPlan}
        results={bulkResults}
        isSubmitting={isBulkCheckingIn}
        onConfirm={() => void handleBulkCheckIn()}
      />

      <CheckInDetailsDialog
        row={detailsRow}
        onOpenChange={(open) => {
          if (!open) setDetailsRow(null);
        }}
        isUndoing={isUndoing}
        onUndo={(id) => void handleUndo(id)}
      />

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close check-in at this desk?</AlertDialogTitle>
            <AlertDialogDescription>
              Scanning and manual check-in will be disabled here until you reopen it. Existing
              attendance records and server-side rules are unchanged.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDeskClosed(true);
                setScannerOpen(false);
                setManualRow(null);
              }}
            >
              Close check-in
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
