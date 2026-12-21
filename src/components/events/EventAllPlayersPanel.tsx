import { sectionColor } from "@/lib/events/section-color";
// Event → Players → "All players": the event's whole player pool with
// tournament assignment. Reads/writes go through eventPlayerPool.functions,
// which reuse tournament_players and per-tournament authorization.

import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { ArrowDown, ArrowUp, Check, X, Clock, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterSearchInput } from "@/components/common/filter-toolbar";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { RegistrationReviewWorkspace } from "@/components/registration/review/RegistrationReviewWorkspace";
import { eventPlayerView, isAwaitingApproval, isUnassignedPlayer } from "./event-player-view";
import { Checkbox } from "@/components/ui/checkbox";
import { EventPlayerSelectionBar } from "./EventPlayerSelectionBar";
import { PanelEmpty, PanelError, PanelTableSkeleton } from "@/components/common/PanelStates";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { EventPlayersEmpty } from "@/components/events/EventPlayersEmpty";
import { SelectedPlayersClubMenu } from "@/components/clubs/SelectedPlayersClubMenu";
import { usePlayerDetailsExport } from "@/components/players/usePlayerDetailsExport";
import { toastError } from "@/lib/errors/toast";
import {
  assignablePlayerIds,
  eventPoolCounts,
  type EventPoolPlayer,
} from "@/lib/events/event-player-pool";
import type { SelectableSection } from "@/lib/events/section-selection";
import {
  assignEventPlayers,
  listEventPlayerPool,
  removeEventPlayer,
} from "@/services/events/eventPlayerPool.functions";

const ALL_SECTIONS = "__all__";

interface Props {
  eventId: string;
  sections: SelectableSection[];
  onAddPlayer?: () => void;
  /** The header's own add-player control, reused in the empty state. */
  addPlayerAction?: ReactNode;
}

export function EventAllPlayersPanel({ eventId, sections, onAddPlayer, addPlayerAction }: Props) {
  const qc = useQueryClient();
  const listFn = useServerFn(listEventPlayerPool);
  const assignFn = useServerFn(assignEventPlayers);
  const removeFn = useServerFn(removeEventPlayer);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [sort, setSort] = useState<"name" | "rating">("name");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const poolQuery = useQuery({
    queryKey: ["event-player-pool", eventId],
    queryFn: () => listFn({ data: { event_id: eventId } }),
  });
  const pool = useMemo(() => poolQuery.data ?? [], [poolQuery.data]);
  const sectionIds = useMemo(() => sections.map((s) => s.id), [sections]);
  const counts = useMemo(() => eventPoolCounts(pool, sectionIds), [pool, sectionIds]);
  const awaiting = pool.filter(isAwaitingApproval).length;
  const unassigned = pool.filter(isUnassignedPlayer).length;
  const sameNames = new Map<string, number>();
  for (const p of pool) {
    const key = p.name.trim().toLowerCase();
    sameNames.set(key, (sameNames.get(key) ?? 0) + 1);
  }
  const rows = useMemo(
    () => eventPlayerView(pool, query, filter, sort, direction),
    [pool, query, filter, sort, direction],
  );
  const sortBy = (column: "name" | "rating") => {
    setDirection(sort === column && direction === 1 ? -1 : 1);
    setSort(column);
    setPage(1);
  };
  const nameOf = (id: string) => sections.find((s) => s.id === id)?.name ?? "Tournament";

  const { exportSelected, exportDialog } = usePlayerDetailsExport("event", eventId, () =>
    pool.filter((p) => selected.has(p.key)).map((p) => p.key),
  );

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["event-player-pool", eventId] });
    void qc.invalidateQueries({ queryKey: ["tournament-enrollments"] });
    void qc.invalidateQueries({ queryKey: ["round-eligibility"] });
    void qc.invalidateQueries({ queryKey: ["event-sections"] });
  };

  const assignMut = useMutation({
    mutationFn: async (target: string) => {
      const targets = target === ALL_SECTIONS ? sectionIds : [target];
      let inserted = 0;
      let skippedAlready = 0;
      let skippedNoRecord = 0;
      for (const tid of targets) {
        const plan = assignablePlayerIds(pool, [...selected], tid);
        skippedAlready += plan.skippedAlready;
        skippedNoRecord = plan.skippedNoRecord;
        if (plan.ids.length === 0) continue;
        const r = await assignFn({
          data: { event_id: eventId, tournament_id: tid, player_ids: plan.ids },
        });
        inserted += r.inserted;
      }
      return { inserted, skippedAlready, skippedNoRecord, target };
    },
    onSuccess: (r) => {
      refresh();
      setSelected(new Set());
      const notes = [
        r.skippedAlready ? `${r.skippedAlready} already there` : "",
        r.skippedNoRecord ? `${r.skippedNoRecord} awaiting approval` : "",
      ].filter(Boolean);
      const where = r.target === ALL_SECTIONS ? "all tournaments" : nameOf(r.target);
      toast.success(
        `Added ${r.inserted} entr${r.inserted === 1 ? "y" : "ies"} to ${where}${notes.length ? ` (${notes.join(", ")})` : ""}`,
      );
    },
    onError: (e) => toastError(e, "We couldn't assign these players. Please try again."),
  });

  // Removes the selected players from the chosen tournament(s) only; their
  // other tournament entries stay. Each removal is checked server-side.
  const removeMut = useMutation({
    mutationFn: async (target: string) => {
      const targets = target === ALL_SECTIONS ? sectionIds : [target];
      const chosen = pool.filter((p) => selected.has(p.key) && p.player_id);
      let removed = 0;
      const failed: string[] = [];
      for (const p of chosen) {
        if (!p.player_id) continue;
        for (const tid of targets) {
          if (!p.assignments.some((a) => a.tournament_id === tid)) continue;
          try {
            await removeFn({
              data: { event_id: eventId, player_id: p.player_id, tournament_id: tid },
            });
            removed += 1;
          } catch {
            failed.push(`${p.name} (${nameOf(tid)})`);
          }
        }
      }
      return { removed, failed, target };
    },
    onSuccess: (r) => {
      refresh();
      setSelected(new Set());
      const where = r.target === ALL_SECTIONS ? "all tournaments" : nameOf(r.target);
      if (r.removed)
        toast.success(`Removed ${r.removed} entr${r.removed === 1 ? "y" : "ies"} from ${where}`);
      else if (!r.failed.length) toast.info(`None of the selected players are in ${where}`);
      if (r.failed.length)
        toast.error(
          `Couldn't remove ${r.failed.join(", ")} — already paired there. Withdraw them in that tournament instead.`,
        );
    },
    onError: (e) => toastError(e, "We couldn't remove these players."),
  });

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  if (poolQuery.isLoading)
    return <PanelTableSkeleton rows={5} columns={4} label="Loading players" />;
  if (poolQuery.error)
    return (
      <PanelError
        message={
          poolQuery.error instanceof Error ? poolQuery.error.message : "Failed to load players"
        }
      />
    );

  if (pool.length === 0)
    return <EventPlayersEmpty onAddPlayer={onAddPlayer} action={addPlayerAction} />;

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * pageSize;
  const pageRows = rows.slice(pageStart, pageStart + pageSize);
  const pageAllSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(r.key));
  const pageSomeSelected = pageRows.some((r) => selected.has(r.key));
  const setFilterAndReset = (f: string) => {
    setFilter(f);
    setPage(1);
  };
  const chips: Array<[string, string, number]> = [
    ["all", "All players", counts.total],
    ...sections.map((s): [string, string, number] => [s.id, s.name, counts.perSection[s.id] ?? 0]),
    ["unassigned", "Unassigned", unassigned],
    ...(awaiting || filter === "awaiting"
      ? [["awaiting", "Awaiting approval", awaiting] as [string, string, number]]
      : []),
  ];

  return (
    <div className="event-players-reference space-y-4">
      {exportDialog}
      <section aria-label="Players in this event" className="ep-overview rounded-[28px]">
        <div className="mb-3.5 flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
          <b className="text-4xl font-medium leading-none tracking-normal sm:text-5xl">
            {counts.total}
          </b>
          <span className="text-text-secondary">players in this event</span>
          <div className="ml-auto flex flex-wrap gap-2">
            {awaiting > 0 ? (
              <Button
                variant="ghost"
                onClick={() => setFilterAndReset("awaiting")}
                className="ep-status h-auto rounded-full px-3.5 py-1.5 font-medium"
              >
                <Clock aria-hidden="true" />
                {awaiting} awaiting approval
              </Button>
            ) : null}
            {unassigned > 0 ? (
              <Button
                variant="ghost"
                type="button"
                onClick={() => setFilterAndReset("unassigned")}
                className="ep-unassigned inline-flex items-center rounded-full px-3.5 py-1.5 text-sm font-medium"
              >
                {unassigned} unassigned
              </Button>
            ) : null}
          </div>
        </div>
        <div className="flex h-3.5 gap-1" aria-hidden="true">
          {sections.map((s, i) =>
            (counts.perSection[s.id] ?? 0) > 0 ? (
              <i
                key={s.id}
                className="min-w-1.5 rounded-full transition-[flex] duration-500"
                style={{ flex: counts.perSection[s.id], background: sectionColor(i) }}
              />
            ) : null,
          )}
          {unassigned > 0 ? (
            <i
              className="ep-stripe text-text-warning min-w-1.5 rounded-full"
              style={{
                flex: unassigned,
              }}
            />
          ) : null}
          {awaiting > 0 ? (
            <i
              className="ep-stripe text-primary min-w-1.5 rounded-full"
              style={{ flex: awaiting }}
            />
          ) : null}
        </div>
        <div className="ep-muted mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
          {sections.map((s, i) => (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <i className="size-2 rounded-full" style={{ background: sectionColor(i) }} />
              {s.name} {counts.perSection[s.id] ?? 0}
            </span>
          ))}
          {unassigned > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <i className="bg-text-warning size-2 rounded-full" />
              Unassigned {unassigned}
            </span>
          ) : null}
          {awaiting > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <i className="bg-primary size-2 rounded-full" />
              Awaiting approval {awaiting}
            </span>
          ) : null}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2.5">
        <div
          role="group"
          aria-label="Filter by tournament"
          className="mobile-scroller min-w-0 max-w-full p-0.5"
        >
          {chips.map(([key, label, n]) => {
            const on = filter === key;
            return (
              <Button
                variant="ghost"
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilterAndReset(key)}
                className={`ep-chip inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors ${
                  on
                    ? "bg-foreground text-background"
                    : "bg-surface-0 text-text-secondary hover:text-foreground"
                }`}
              >
                {label}
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-current/15 px-1.5 text-xs">
                  {n}
                </span>
              </Button>
            );
          })}
        </div>
        <FilterSearchInput
          id="event-players-search"
          value={query}
          onChange={(next) => {
            setQuery(next);
            setPage(1);
          }}
          placeholder="Search name, ID or federation"
          label="Search players"
          className="ml-auto basis-full sm:max-w-md sm:basis-60"
        />
      </div>

      <section className="ep-table @container min-w-0 rounded-[28px] p-3 sm:p-5">
        {rows.length === 0 ? (
          <PanelEmpty title="No matching players" description="Try a different search or filter." />
        ) : (
          <>
            <div className="text-text-secondary hidden grid-cols-[44px_minmax(180px,2fr)_minmax(110px,1fr)_100px_minmax(160px,1.2fr)] items-center gap-3 px-3.5 pb-2 pt-1 text-[13px] @[760px]:grid">
              <Checkbox
                aria-label="Select all players on this page"
                checked={pageAllSelected ? true : pageSomeSelected ? "indeterminate" : false}
                onCheckedChange={(v) =>
                  setSelected((prev) => {
                    const next = new Set(prev);
                    for (const r of pageRows) {
                      if (v) next.add(r.key);
                      else next.delete(r.key);
                    }
                    return next;
                  })
                }
              />
              <span
                role="columnheader"
                aria-sort={
                  sort === "name" ? (direction === 1 ? "ascending" : "descending") : "none"
                }
              >
                <Button
                  variant="ghost"
                  onClick={() => sortBy("name")}
                  className="h-auto p-0 font-normal"
                >
                  Player{sort === "name" ? direction === 1 ? <ArrowUp /> : <ArrowDown /> : null}
                </Button>
              </span>
              <span>ID</span>
              <span
                role="columnheader"
                aria-sort={
                  sort === "rating" ? (direction === 1 ? "ascending" : "descending") : "none"
                }
              >
                <Button
                  variant="ghost"
                  onClick={() => sortBy("rating")}
                  className="h-auto p-0 font-normal"
                >
                  Rating{sort === "rating" ? direction === 1 ? <ArrowUp /> : <ArrowDown /> : null}
                </Button>
              </span>
              <span>Tournament</span>
            </div>
            <ul className="space-y-1.5">
              {pageRows.map((p) => {
                const isSel = selected.has(p.key);
                return (
                  <li
                    key={p.key}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("button,[role=checkbox]")) return;
                      toggle(p.key);
                    }}
                    className={`ep-row grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 rounded-[22px] px-3.5 py-2.5 transition-colors @[760px]:grid-cols-[44px_minmax(180px,2fr)_minmax(110px,1fr)_100px_minmax(160px,1.2fr)] @[760px]:items-center ${
                      isSel ? "ep-row-selected" : "bg-muted/60 hover:bg-muted/40"
                    }`}
                  >
                    <span className="flex items-center">
                      <Checkbox
                        aria-label={`Select ${p.name}`}
                        checked={isSel}
                        onCheckedChange={() => toggle(p.key)}
                      />
                    </span>
                    <div className="flex min-w-0 items-center gap-3">
                      <PlayerAvatar
                        className="ep-avatar"
                        name={p.name}
                        playerId={p.player_id}
                        avatarSlug={p.avatar_slug}
                      />
                      <div className="flex min-w-0 flex-wrap items-center">
                        <b className="truncate font-medium" title={p.name}>
                          {p.name}
                        </b>
                        {(sameNames.get(p.name.trim().toLowerCase()) ?? 0) > 1 ? (
                          <span
                            className="ep-duplicate"
                            title="Another player in this event has the same name"
                          >
                            Same name
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <span className="text-text-secondary col-start-2 row-start-2 font-mono text-sm @[760px]:col-start-auto @[760px]:row-start-auto">
                      {p.registration_number ?? p.external_id ?? "—"}
                    </span>
                    <span
                      className={`col-start-3 row-start-1 self-center @[760px]:col-start-auto @[760px]:row-start-auto ${
                        p.rating ? "font-semibold" : "text-text-secondary"
                      }`}
                    >
                      {p.rating || "Unrated"}
                    </span>
                    <div className="col-start-3 row-start-2 flex flex-wrap items-center justify-end gap-1.5 @[760px]:col-start-auto @[760px]:row-start-auto @[760px]:justify-start">
                      {p.assignments.length === 0 ? (
                        <span
                          className={`${isAwaitingApproval(p) ? "ep-status" : "ep-unassigned"} whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-medium`}
                        >
                          {isAwaitingApproval(p) ? "Awaiting approval" : "Unassigned"}
                        </span>
                      ) : (
                        p.assignments.map((a) => {
                          const idx = sectionIds.indexOf(a.tournament_id);
                          const color = sectionColor(idx < 0 ? 0 : idx);
                          return (
                            <span
                              key={a.tournament_id}
                              className="whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-medium"
                              style={{
                                color,
                                background: `color-mix(in srgb, ${color} 15%, transparent)`,
                              }}
                            >
                              {nameOf(a.tournament_id)}
                            </span>
                          );
                        })
                      )}
                      {isAwaitingApproval(p) && p.registration_id ? (
                        <span className="inline-flex gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Review approval"
                            aria-label={`Review approval for ${p.name}`}
                            className="size-8 rounded-full bg-surface-0 text-success"
                            onClick={() => setReviewId(p.registration_id)}
                          >
                            <Check />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Review rejection"
                            aria-label={`Review rejection for ${p.name}`}
                            className="size-8 rounded-full bg-surface-0 text-destructive"
                            onClick={() => setReviewId(p.registration_id)}
                          >
                            <X />
                          </Button>
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <div className="text-text-secondary mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>
            {rows.length
              ? `Showing ${pageStart + 1}–${pageStart + pageRows.length} of ${rows.length} players`
              : "0 players"}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              type="button"
              aria-label="Previous page"
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
              className="ep-page grid size-9 place-items-center rounded-full disabled:opacity-40"
            >
              <ChevronLeft className="size-4" />
            </Button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter(
                (n) =>
                  totalPages <= 7 || Math.abs(n - currentPage) <= 1 || n === 1 || n === totalPages,
              )
              .map((n) => (
                <Button
                  variant="ghost"
                  key={n}
                  type="button"
                  aria-current={n === currentPage ? "page" : undefined}
                  onClick={() => setPage(n)}
                  className={`ep-page grid size-9 place-items-center rounded-full font-medium ${
                    n === currentPage
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground"
                  }`}
                >
                  {n}
                </Button>
              ))}
            <Button
              variant="ghost"
              type="button"
              aria-label="Next page"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
              className="ep-page grid size-9 place-items-center rounded-full disabled:opacity-40"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <label className="flex items-center gap-2">
            Rows
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="bg-muted text-foreground h-9 rounded-full px-3"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </label>
        </div>
      </section>

      {selected.size > 0 ? (
        <SelectedPlayersClubMenu
          playerIds={pool.flatMap((p) => (selected.has(p.key) && p.player_id ? [p.player_id] : []))}
          onDone={() => setSelected(new Set())}
          onExport={exportSelected}
          renderActions={({ onAddToClub, onCreateClub, disabled }) => (
            <EventPlayerSelectionBar
              count={selected.size}
              awaiting={pool.filter((p) => selected.has(p.key) && isAwaitingApproval(p)).length}
              assigned={pool.filter((p) => selected.has(p.key) && p.assignments.length > 0).length}
              matching={rows.length}
              tournaments={sections.map((s) => ({
                id: s.id,
                name: s.name,
                count: counts.perSection[s.id] ?? 0,
                adds: assignablePlayerIds(pool, [...selected], s.id).ids.length,
              }))}
              busy={assignMut.isPending || removeMut.isPending}
              clubsDisabled={disabled}
              removableTournaments={sections
                .map((s) => ({
                  id: s.id,
                  name: s.name,
                  selected: pool.filter(
                    (p) =>
                      selected.has(p.key) && p.assignments.some((a) => a.tournament_id === s.id),
                  ).length,
                }))
                .filter((s) => s.selected > 0)}
              onClear={() => setSelected(new Set())}
              onAdd={(id) => assignMut.mutate(id)}
              onRemove={(id) => removeMut.mutate(id)}
              onApprove={() => {
                const pending = pool.find(
                  (p) => selected.has(p.key) && isAwaitingApproval(p) && p.registration_id,
                );
                if (pending?.registration_id) setReviewId(pending.registration_id);
              }}
              onExport={exportSelected}
              onSelectMatching={() =>
                setSelected((prev) => new Set([...prev, ...rows.map((p) => p.key)]))
              }
              onAddToClub={onAddToClub}
              onCreateClub={onCreateClub}
            />
          )}
        />
      ) : null}
      <Dialog
        open={reviewId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setReviewId(null);
            refresh();
          }
        }}
      >
        <DialogContent
          className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl"
          aria-describedby={undefined}
        >
          <DialogTitle>Review registration</DialogTitle>
          {reviewId ? <RegistrationReviewWorkspace registrationId={reviewId} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
