/**
 * Pure presentation filters for the Tournaments browser (Events / Standalone
 * grouping). No server calls here — the page applies these to rows the list
 * endpoints already returned, so every combination of search, type filter and
 * archive filter stays instant and consistent.
 */
import { includesTerm } from "@/lib/search";

export type DesktopTournamentTab = "all" | "events" | "standalone" | "archived";

/** Desktop type tabs show active rows; the archive tab shows both archived kinds. */
export function desktopTournamentTabFilters(tab: DesktopTournamentTab) {
  return {
    filter: tab === "archived" ? ("all" as const) : tab,
    archiveFilter: tab === "archived" ? ("archived" as const) : ("active" as const),
  };
}

/** Active = anything not archived; Archived = only archived; All = both. */
export type ArchiveStatusFilter = "active" | "archived" | "all";

export function matchesStatusFilter(status: string, filter: ArchiveStatusFilter): boolean {
  if (filter === "all") return true;
  return (filter === "archived") === (status === "archived");
}

/** Case-insensitive substring match on name or slug; an empty term matches all. */
export function recordMatchesSearch(
  record: { name: string; slug?: string | null },
  term: string,
): boolean {
  const t = term.trim().toLowerCase();
  if (t === "") return true;
  return includesTerm(record.name, t) || includesTerm(record.slug, t);
}
