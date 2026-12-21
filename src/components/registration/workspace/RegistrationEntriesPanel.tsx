import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { StatusBadge } from "@/components/common/StatusBadge";
import { entryAvatarSlugs } from "@/lib/registration/entryAvatars";
import { FilterSearchInput } from "@/components/common/filter-toolbar";
import { PanelEmpty, PanelError, PanelTableSkeleton } from "@/components/common/PanelStates";
import type { EntryViewRow } from "@/lib/registration/eventEntryView";
import type { WorkspaceSubmission } from "@/services/registration/registrationWorkspace.functions";

type Entry = EntryViewRow<WorkspaceSubmission>;
const awaiting = (row: Entry) => row.status === "pending" || row.status === "payment_pending";
const reference = (row: Entry) => row.registration_number ?? row.parent?.registration_number ?? "—";

export function RegistrationEntriesPanel({
  entries,
  total,
  pending,
  loading,
  error,
  fetching,
  onRetry,
  onReview,
}: {
  entries: readonly Entry[];
  total: number;
  pending: number;
  loading: boolean;
  error: boolean;
  fetching: boolean;
  onRetry: () => void;
  onReview: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<"name" | "submitted">("submitted");
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(1);
  const avatarSlugs = useMemo(() => entryAvatarSlugs(entries), [entries]);
  const { groups, unassigned } = useMemo(() => {
    const counts = new Map<string, number>();
    let unassignedCount = 0;
    for (const row of entries) {
      if (!row.tournament_name) unassignedCount += 1;
      else counts.set(row.tournament_name, (counts.get(row.tournament_name) ?? 0) + 1);
    }
    const groups = [...counts].map(([name, count], index) => ({ name, count, tone: index % 5 }));
    return { groups, unassigned: unassignedCount };
  }, [entries]);
  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return entries
      .filter((row) => {
        const matchesFilter =
          filter === "all" ||
          (filter === "awaiting"
            ? awaiting(row)
            : filter === "unassigned"
              ? !row.tournament_name
              : row.tournament_name === filter.slice(11));
        return (
          matchesFilter &&
          (!term ||
            [row.full_name, row.email, reference(row)].some((value) =>
              value?.toLowerCase().includes(term),
            ))
        );
      })
      .sort((a, b) => {
        const comparison =
          sort === "name"
            ? a.full_name.localeCompare(b.full_name)
            : new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime();
        return (ascending ? comparison : -comparison) || a.id.localeCompare(b.id);
      });
  }, [entries, filter, query, sort, ascending]);
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * 10;
  const changeFilter = (value: string) => {
    setFilter(value);
    setPage(1);
  };
  const sortBy = (value: "name" | "submitted") => {
    setAscending(sort === value ? !ascending : value === "name");
    setSort(value);
    setPage(1);
  };
  const chips = [
    { value: "all", label: "All entries", count: total },
    ...groups.map(({ name, count }) => ({ value: `tournament:${name}`, label: name, count })),
    ...(unassigned > 0 ? [{ value: "unassigned", label: "Unassigned", count: unassigned }] : []),
    { value: "awaiting", label: "Awaiting review", count: pending },
  ];
  return (
    <div className="event-players-reference registration-entries-reference space-y-4">
      <header className="ep-head flex flex-wrap items-end justify-between gap-3">
        <h2>Entries</h2>
      </header>
      <section aria-label="Registration entries summary" className="ep-overview rounded-[28px]">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
          <b className="text-4xl font-medium leading-none sm:text-5xl">{total}</b>
          <span className="text-text-secondary">
            {total === 1 ? "entry" : "entries"} in this form
          </span>
          {pending > 0 ? (
            <Button
              variant="ghost"
              className="ep-status ml-auto h-auto rounded-full px-3.5 py-2"
              onClick={() => changeFilter("awaiting")}
            >
              <Clock aria-hidden="true" />
              {pending} awaiting review
            </Button>
          ) : null}
        </div>
        {groups.length > 0 || unassigned > 0 ? (
          <>
            <div className="mt-4 flex h-3.5 gap-1" aria-hidden="true">
              {groups.map((group) => (
                <i
                  key={group.name}
                  data-tone={group.tone}
                  className="re-section-fill min-w-1.5 rounded-full transition-[flex] duration-500"
                  style={{ flex: group.count }}
                />
              ))}
              {unassigned > 0 ? (
                <i
                  className="ep-stripe text-text-warning min-w-1.5 rounded-full transition-[flex] duration-500"
                  style={{ flex: unassigned }}
                />
              ) : null}
              {pending > 0 ? (
                <i
                  className="ep-stripe text-primary min-w-1.5 rounded-full transition-[flex] duration-500"
                  style={{ flex: pending }}
                />
              ) : null}
            </div>
            <div className="ep-muted mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {groups.map((group) => (
                <span key={group.name} className="inline-flex items-center gap-1.5">
                  <i
                    data-tone={group.tone}
                    className="re-section-fill size-2 shrink-0 rounded-full"
                  />
                  {group.name} {group.count}
                </span>
              ))}
              {unassigned > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  <i className="bg-text-warning size-2 shrink-0 rounded-full" />
                  Unassigned {unassigned}
                </span>
              ) : null}
              {pending > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  <i className="bg-primary size-2 shrink-0 rounded-full" />
                  Awaiting review {pending}
                </span>
              ) : null}
            </div>
          </>
        ) : null}
      </section>
      <div
        role="group"
        aria-label="Filter entries"
        className="mobile-scroller min-w-0 max-w-full gap-2.5 p-0.5"
      >
        {chips.map((chip) => (
          <Button
            key={chip.value}
            variant="ghost"
            aria-pressed={filter === chip.value}
            onClick={() => changeFilter(chip.value)}
            className="ep-chip inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full"
          >
            {chip.label}
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-current/15 px-1.5 text-xs">
              {chip.count}
            </span>
          </Button>
        ))}
      </div>
      <div className="flex justify-end">
        <FilterSearchInput
          id="event-entries-search"
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(1);
          }}
          placeholder="Search name, ID or email"
          label="Search entries"
          className="w-full sm:max-w-md"
        />
      </div>
      <section
        aria-label="Registration entries"
        className="ep-table @container min-w-0 rounded-[28px] p-3 sm:p-5"
      >
        {loading ? (
          <PanelTableSkeleton label="Loading registrations" rows={6} columns={5} />
        ) : error ? (
          <PanelError
            message="Couldn't load registrations. Please try again."
            action={
              <Button variant="outline" loading={fetching} onClick={onRetry}>
                Retry
              </Button>
            }
          />
        ) : rows.length === 0 ? (
          <PanelEmpty title={entries.length === 0 ? "No submissions yet" : "No matching entries"} />
        ) : (
          <>
            <div className="re-entry-grid hidden items-center gap-3 px-3.5 pb-3 pt-1 text-sm text-text-secondary @[800px]:grid">
              <span
                role="columnheader"
                aria-sort={sort === "name" ? (ascending ? "ascending" : "descending") : "none"}
              >
                <Button
                  variant="ghost"
                  className="h-auto p-0 font-normal"
                  onClick={() => sortBy("name")}
                >
                  Participant{sort === "name" ? ascending ? <ArrowUp /> : <ArrowDown /> : null}
                </Button>
              </span>
              <span>ID</span>
              <span>Tournament</span>
              <span>Status</span>
              <span
                role="columnheader"
                aria-sort={sort === "submitted" ? (ascending ? "ascending" : "descending") : "none"}
              >
                <Button
                  variant="ghost"
                  className="h-auto p-0 font-normal"
                  onClick={() => sortBy("submitted")}
                >
                  Submitted{sort === "submitted" ? ascending ? <ArrowUp /> : <ArrowDown /> : null}
                </Button>
              </span>
            </div>
            <ul className="space-y-1.5">
              {rows.slice(start, start + 10).map((row) => {
                const group = row.tournament_name
                  ? groups.find((item) => item.name === row.tournament_name)
                  : undefined;
                return (
                  <li key={row.id}>
                    <Button
                      variant="ghost"
                      aria-label={`Review ${row.full_name}`}
                      onClick={() => onReview(row.id)}
                      className="ep-row re-entry-grid grid h-auto w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 rounded-[22px] px-3.5 py-3 text-left font-normal whitespace-normal @[800px]:items-center"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <PlayerAvatar
                          name={row.full_name}
                          playerId={row.player_id ?? row.parent?.player_id}
                          avatarSlug={avatarSlugs.get(row.id)}
                          className="ep-avatar"
                        />
                        <span className="min-w-0">
                          <b className="block break-words font-medium">{row.full_name}</b>
                          {row.email ? (
                            <span className="ep-muted block break-all text-xs">{row.email}</span>
                          ) : null}
                        </span>
                      </span>
                      <span className="ep-muted col-start-1 row-start-2 pl-[54px] font-mono text-xs @[800px]:col-start-auto @[800px]:row-start-auto @[800px]:pl-0">
                        {reference(row)}
                      </span>
                      <span className="col-start-1 row-start-3 pl-[54px] @[800px]:col-start-auto @[800px]:row-start-auto @[800px]:pl-0">
                        {group ? (
                          <span
                            data-tone={group.tone}
                            className="re-section-badge inline-block max-w-full break-words rounded-full px-3 py-1 text-xs font-medium"
                          >
                            {row.tournament_name}
                          </span>
                        ) : (
                          <span className="ep-unassigned inline-block max-w-full break-words rounded-full px-3 py-1 text-xs font-medium">
                            Unassigned
                          </span>
                        )}
                      </span>
                      <StatusBadge
                        domain="registration"
                        status={row.status}
                        className="col-start-2 row-start-1 w-fit max-w-full self-center justify-self-start rounded-full px-3 py-1 text-xs whitespace-normal @[800px]:col-start-auto @[800px]:row-start-auto"
                      />
                      <time
                        dateTime={row.submitted_at}
                        className="ep-muted col-start-2 row-start-2 text-right text-xs @[800px]:col-start-auto @[800px]:row-start-auto @[800px]:text-left"
                      >
                        {new Date(row.submitted_at).toLocaleDateString()}
                      </time>
                    </Button>
                  </li>
                );
              })}
            </ul>
            <footer className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-text-secondary">
              <span>
                {start + 1}–{Math.min(start + 10, rows.length)} of {rows.length} entries
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="ep-page rounded-full"
                  aria-label="Previous page"
                  title="Previous page"
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  <ChevronLeft />
                </Button>
                <span>
                  {currentPage} / {pages}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="ep-page rounded-full"
                  aria-label="Next page"
                  title="Next page"
                  disabled={currentPage === pages}
                  onClick={() => setPage(currentPage + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
