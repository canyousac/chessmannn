// Phase 6.0 Sprint 1 — single source of check-in state for the tournament UI.
//
// Mirrors `useTournamentRegistration`: one query, all derivations from the
// pure attendance domain. Sprint 2 added QR scanning; Sprint 3 adds debounced
// search, manual check-in and the selection state Sprint 4 (bulk check-in)
// will consume. Every mutation invalidates the same single query key.

import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  EMPTY_ATTENDANCE_QUERY,
  facetValues,
  filterAttendance,
  pruneSelection,
  selectableIds,
  summarizeAttendance,
  toggleSelection,
  type AttendanceQuery,
  type AttendanceRow,
  type AttendanceSummary,
  type CheckInMethod,
} from "@/lib/checkin/attendance";
import {
  planBulkCheckIn,
  summarizeBulkResults,
  undoError,
  type BulkCheckInPlan,
  type BulkCheckInResult,
  type BulkCheckInSummary,
  type UndoOutcome,
} from "@/lib/checkin/bulk";
import { scanError, type ScanOutcome } from "@/lib/checkin/scan";
import { buildAttendanceTimeline, type AttendanceEvent } from "@/lib/checkin/timeline";
import {
  bulkCheckIn as bulkCheckInFn,
  confirmCheckIn,
  listTournamentCheckins,
  undoTournamentCheckIn,
  validateCheckInRegistration,
  validateCheckInScan,
} from "@/services/checkin/checkin.functions";

/** Keystroke-to-filter delay for the live search bar. */
export const SEARCH_DEBOUNCE_MS = 200;

export interface TournamentCheckInState {
  isLoading: boolean;
  error: Error | null;
  /** Everything registered for the tournament. */
  rows: AttendanceRow[];
  /** `rows` narrowed by the current query. */
  visibleRows: AttendanceRow[];
  summary: AttendanceSummary;
  sections: string[];
  categories: string[];
  query: AttendanceQuery;
  /** Raw, undebounced search box value. */
  searchInput: string;
  setSearchInput: (value: string) => void;
  setQuery: (patch: Partial<AttendanceQuery>) => void;
  resetQuery: () => void;
  /** True when the tournament has no registrations at all. */
  isEmpty: boolean;
  /** True when nobody is eligible to be checked in yet. */
  hasNoConfirmed: boolean;
  /** Validates a scanned QR payload. Read-only — never marks attendance. */
  scanPass: (payload: string) => Promise<ScanOutcome>;
  /** Validates a roster row through the same pipeline as `scanPass`. */
  previewRegistration: (registrationId: string) => Promise<ScanOutcome>;
  /** Marks attendance for a previewed player and refreshes the dashboard. */
  checkInPlayer: (registrationId: string, method?: CheckInMethod) => Promise<ScanOutcome>;
  isValidatingScan: boolean;
  isCheckingIn: boolean;
  /** Sprint 4 hook — multi-select state, no bulk action wired yet. */
  selectedIds: ReadonlySet<string>;
  toggleSelected: (registrationId: string) => void;
  toggleAllVisible: () => void;
  clearSelection: () => void;
  /** Visible rows that a bulk check-in could act on. */
  selectableVisibleIds: string[];
  /** Sprint 4 — what a bulk run would attempt vs skip, before writing. */
  bulkPlan: BulkCheckInPlan;
  /** Runs the batch through the shared validation pipeline (method "manual"). */
  runBulkCheckIn: () => Promise<BulkCheckInSummary>;
  isBulkCheckingIn: boolean;
  /** Last batch result, kept so the dialog can show a partial-success summary. */
  bulkResults: BulkCheckInResult[] | null;
  clearBulkResults: () => void;
  /** Reverses an attendance mark; the audit row is preserved. */
  undoCheckIn: (registrationId: string) => Promise<UndoOutcome>;
  isUndoing: boolean;
  /** Recent attendance activity: persisted check-ins plus this session's actions. */
  timeline: AttendanceEvent[];
}

export function checkInQueryKey(tournamentId: string | undefined) {
  return ["tournament-checkins", tournamentId] as const;
}

export function useTournamentCheckIn(
  tournamentId: string | undefined,
  enabled = true,
): TournamentCheckInState {
  const listCheckins = useServerFn(listTournamentCheckins);
  const [query, setQueryState] = useState<AttendanceQuery>(EMPTY_ATTENDANCE_QUERY);
  const [searchInput, setSearchInputState] = useState("");

  const checkinsQuery = useQuery({
    queryKey: checkInQueryKey(tournamentId),
    queryFn: () => listCheckins({ data: { tournament_id: tournamentId! } }),
    enabled: Boolean(tournamentId) && enabled,
    // Search/filter/selection are client-side derivations of this one list, so
    // a 1000-player roster is fetched once, not on every keystroke or re-render.
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });

  const validateScan = useServerFn(validateCheckInScan);
  const validateRegistration = useServerFn(validateCheckInRegistration);
  const confirmScan = useServerFn(confirmCheckIn);
  const queryClient = useQueryClient();
  const [isValidatingScan, setIsValidatingScan] = useState(false);
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set<string>());
  const runBulk = useServerFn(bulkCheckInFn);
  const undoFn = useServerFn(undoTournamentCheckIn);
  const [isBulkCheckingIn, setIsBulkCheckingIn] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const [bulkResults, setBulkResults] = useState<BulkCheckInResult[] | null>(null);
  const [sessionEvents, setSessionEvents] = useState<AttendanceEvent[]>([]);

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (debounceTimer.current !== null) clearTimeout(debounceTimer.current);
    },
    [],
  );

  const setSearchInput = useCallback((value: string) => {
    setSearchInputState(value);
    if (debounceTimer.current !== null) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      setQueryState((current) => ({ ...current, search: value }));
    }, SEARCH_DEBOUNCE_MS);
  }, []);

  const scanPass = useCallback(
    async (payload: string): Promise<ScanOutcome> => {
      if (!tournamentId) return scanError("invalid_qr");
      setIsValidatingScan(true);
      try {
        return await validateScan({ data: { tournament_id: tournamentId, payload } });
      } catch {
        return scanError("network");
      } finally {
        setIsValidatingScan(false);
      }
    },
    [tournamentId, validateScan],
  );

  const previewRegistration = useCallback(
    async (registrationId: string): Promise<ScanOutcome> => {
      if (!tournamentId) return scanError("unknown_token");
      setIsValidatingScan(true);
      try {
        return await validateRegistration({
          data: { tournament_id: tournamentId, registration_id: registrationId },
        });
      } catch {
        return scanError("network");
      } finally {
        setIsValidatingScan(false);
      }
    },
    [tournamentId, validateRegistration],
  );

  const checkInPlayer = useCallback(
    async (registrationId: string, method: CheckInMethod = "qr"): Promise<ScanOutcome> => {
      if (!tournamentId) return scanError("invalid_qr");
      setIsCheckingIn(true);
      try {
        const outcome = await confirmScan({
          data: { tournament_id: tournamentId, registration_id: registrationId, method },
        });
        if (outcome.kind !== "error") {
          await queryClient.invalidateQueries({ queryKey: checkInQueryKey(tournamentId) });
        }
        return outcome;
      } catch {
        return scanError("network");
      } finally {
        setIsCheckingIn(false);
      }
    },
    [confirmScan, queryClient, tournamentId],
  );

  const rows = useMemo(() => checkinsQuery.data ?? [], [checkinsQuery.data]);
  const summary = useMemo(() => summarizeAttendance(rows), [rows]);
  const visibleRows = useMemo(() => filterAttendance(rows, query), [rows, query]);
  const sections = useMemo(() => facetValues(rows, "section"), [rows]);
  const categories = useMemo(() => facetValues(rows, "category"), [rows]);
  const selectableVisibleIds = useMemo(() => selectableIds(visibleRows), [visibleRows]);

  const toggleSelected = useCallback((registrationId: string) => {
    setSelectedIds((current) => toggleSelection(current, registrationId));
  }, []);

  const toggleAllVisible = useCallback(() => {
    setSelectedIds((current) => {
      const allSelected =
        selectableVisibleIds.length > 0 && selectableVisibleIds.every((id) => current.has(id));
      if (allSelected) {
        const next = new Set(current);
        for (const id of selectableVisibleIds) next.delete(id);
        return next;
      }
      return new Set([...current, ...selectableVisibleIds]);
    });
  }, [selectableVisibleIds]);

  const clearSelection = useCallback(() => setSelectedIds(new Set<string>()), []);

  const bulkPlan = useMemo(() => planBulkCheckIn(rows, selectedIds), [rows, selectedIds]);

  const runBulkCheckIn = useCallback(async (): Promise<BulkCheckInSummary> => {
    const ids = bulkPlan.eligible.map((row) => row.registration_id);
    if (!tournamentId || ids.length === 0) {
      const empty = summarizeBulkResults([]);
      setBulkResults([]);
      return empty;
    }

    setIsBulkCheckingIn(true);
    try {
      const results = await runBulk({
        data: { tournament_id: tournamentId, registration_ids: ids, method: "manual" as const },
      });
      setBulkResults(results);
      const summary = summarizeBulkResults(results);
      const at = new Date().toISOString();
      setSessionEvents((current) => [
        {
          id: `bulk:${at}`,
          kind: "bulk_check_in" as const,
          at,
          label: `Bulk check-in · ${summary.checkedIn} player${summary.checkedIn === 1 ? "" : "s"}`,
          method: "manual" as const,
          detail:
            summary.alreadyCheckedIn + summary.skipped > 0
              ? `${summary.alreadyCheckedIn} already in · ${summary.skipped} skipped`
              : null,
        },
        ...current,
      ]);
      // One refetch for the whole batch — never one per player.
      await queryClient.invalidateQueries({ queryKey: checkInQueryKey(tournamentId) });
      setSelectedIds(new Set<string>());
      return summary;
    } catch {
      const failed: BulkCheckInResult[] = ids.map((id) => ({
        registration_id: id,
        full_name:
          bulkPlan.eligible.find((row) => row.registration_id === id)?.full_name ?? "Player",
        status: "skipped" as const,
        reason: "network" as const,
        method: null,
      }));
      setBulkResults(failed);
      return summarizeBulkResults(failed);
    } finally {
      setIsBulkCheckingIn(false);
    }
  }, [bulkPlan, queryClient, runBulk, tournamentId]);

  const clearBulkResults = useCallback(() => setBulkResults(null), []);

  const undoCheckIn = useCallback(
    async (registrationId: string): Promise<UndoOutcome> => {
      if (!tournamentId) return undoError("unknown_token");
      setIsUndoing(true);
      try {
        const outcome = await undoFn({
          data: { tournament_id: tournamentId, registration_id: registrationId },
        });
        if (outcome.kind === "undone") {
          setSessionEvents((current) => [
            {
              id: `undo:${registrationId}:${outcome.undone_at}`,
              kind: "undo" as const,
              at: outcome.undone_at,
              label: outcome.player.full_name,
              method: null,
              detail: "Check-in reversed",
            },
            ...current,
          ]);
          await queryClient.invalidateQueries({ queryKey: checkInQueryKey(tournamentId) });
        }
        return outcome;
      } catch {
        return undoError("network");
      } finally {
        setIsUndoing(false);
      }
    },
    [queryClient, tournamentId, undoFn],
  );

  const timeline = useMemo(
    () => buildAttendanceTimeline(rows, sessionEvents),
    [rows, sessionEvents],
  );

  // A refetch or status change can make a selected row ineligible — drop it.
  useEffect(() => {
    setSelectedIds((current) => {
      if (current.size === 0) return current;
      const next = pruneSelection(current, rows);
      return next.size === current.size ? current : next;
    });
  }, [rows]);

  return {
    isLoading: checkinsQuery.isLoading,
    error: checkinsQuery.error instanceof Error ? checkinsQuery.error : null,
    rows,
    visibleRows,
    summary,
    sections,
    categories,
    query,
    searchInput,
    setSearchInput,
    setQuery: (patch) => setQueryState((current) => ({ ...current, ...patch })),
    resetQuery: () => {
      setSearchInputState("");
      setQueryState(EMPTY_ATTENDANCE_QUERY);
    },
    isEmpty: rows.length === 0,
    hasNoConfirmed: rows.length > 0 && summary.confirmed === 0,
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
    timeline,
  };
}
