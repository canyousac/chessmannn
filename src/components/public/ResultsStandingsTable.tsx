import { useEffect, useMemo, useState } from "react";
import { FilterSearchInput } from "@/components/common/filter-toolbar";
import { ReportTableView } from "@/components/reports/ReportTableView";
import { buildStandingsReport, isPlayerCell } from "@/lib/reports/tournament-reports";
import type { PublicTournamentSnapshot } from "@/services/public/public.types";

/**
 * The Results standings table. Single implementation shared by the public
 * Results page and the organizer Standings tab.
 */
export function ResultsStandingsTable({ snapshot }: { snapshot: PublicTournamentSnapshot }) {
  const [search, setSearch] = useState("");
  const tournamentId = snapshot.tournament.id;
  const storageKey = `public-standings-pins:${tournamentId}`;
  const [savedPins, setSavedPins] = useState<{ tournamentId: string; ids: string[] }>({
    tournamentId,
    ids: [],
  });
  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]");
      setSavedPins({
        tournamentId,
        ids: Array.isArray(stored)
          ? stored.filter((id): id is string => typeof id === "string")
          : [],
      });
    } catch {
      setSavedPins({ tournamentId, ids: [] });
    }
  }, [storageKey, tournamentId]);
  const pinnedIds = useMemo(
    () => (savedPins.tournamentId === tournamentId ? savedPins.ids : []),
    [savedPins, tournamentId],
  );
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const togglePin = (playerId: string) => {
    const next = pinnedSet.has(playerId)
      ? pinnedIds.filter((id) => id !== playerId)
      : [...pinnedIds, playerId];
    setSavedPins({ tournamentId, ids: next });
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Browser storage may be unavailable; keep the current view usable.
    }
  };
  const report = useMemo(() => buildStandingsReport(snapshot, snapshot.standings), [snapshot]);
  const query = search.trim().toLocaleLowerCase();
  const filteredReport = useMemo(() => {
    const visibleRows = query
      ? report.rows.filter((row) => {
          const player = row[1];
          return isPlayerCell(player) && player.primary.toLocaleLowerCase().includes(query);
        })
      : report.rows;
    // Stable partition: pins rise above the official order, but rank values stay intact.
    return {
      ...report,
      rows: [
        ...visibleRows.filter(
          (row) => isPlayerCell(row[1]) && pinnedSet.has(row[1].playerId ?? ""),
        ),
        ...visibleRows.filter(
          (row) => !isPlayerCell(row[1]) || !pinnedSet.has(row[1].playerId ?? ""),
        ),
      ],
    };
  }, [report, query, pinnedSet]);

  return (
    <div className="space-y-4" data-tour="standings-table">
      <div role="search" aria-label="Search standings" className="no-print flex">
        <FilterSearchInput
          id="results-player-search"
          value={search}
          onChange={setSearch}
          placeholder="Search player"
        />
      </div>
      {query && filteredReport.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No players found.</p>
      ) : (
        <ReportTableView
          table={filteredReport}
          rounds={snapshot.rounds}
          publicTable
          showTitle={false}
          pinnedPlayerIds={pinnedSet}
          onTogglePlayerPin={togglePin}
        />
      )}
    </div>
  );
}
