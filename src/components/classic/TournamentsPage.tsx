import { LegacyEventRestoreDialog } from "@/components/events/LegacyEventRestoreDialog";
// Shared Tournaments workspace list: signed-in route and public /demo use it.
import { useNavigate } from "@tanstack/react-router";
import { useWorkspaceMode } from "@/components/workspace/WorkspaceMode";
import { demoTournament } from "@/lib/onboarding/demo-tournament";
import { toastError } from "@/lib/errors/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FolderPlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterSearchInput } from "@/components/common/filter-toolbar";
import {
  desktopTournamentTabFilters,
  type DesktopTournamentTab,
} from "@/lib/tournaments/browser-filters";
import { CenterTabBar } from "@/components/registration/center/CenterShell";
import { PanelError } from "@/components/common/PanelStates";
import { CardListSkeleton } from "@/components/common/Skeletons";
import { cn } from "@/lib/utils";
import { TournamentForm } from "@/components/tournaments/TournamentForm";
import { EventFormDialog } from "@/components/events/EventFormDialog";
import {
  ContextualTips,
  TipsButton,
  useContextualTipsAutoOpen,
} from "@/components/tips/ContextualTips";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileTournamentsList } from "@/components/classic/MobileTournamentsList";
import { TournamentsFirstUseEmpty } from "@/components/tournaments/TournamentsFirstUseEmpty";
import { isFirstUseEmpty } from "@/lib/tournaments/first-use-empty";
import {
  applyManualOrder,
  starredRowKey,
  useRowPositions,
  useStarredRows,
} from "@/lib/tournaments/starred";
import { ReorderableList } from "@/components/classic/ReorderableList";

function rowStarKey(
  row:
    { kind: "event"; event: { id: string } } | { kind: "tournament"; tournament: { id: string } },
): string {
  return starredRowKey(row.kind, row.kind === "event" ? row.event.id : row.tournament.id);
}
import { PlayingInList } from "@/components/tournaments/PlayingInList";
import {
  EventGroup,
  StandaloneRow,
  type TournamentsFilter,
} from "@/components/classic/TournamentsBrowser";
import {
  EventPermanentDeleteDialog,
  TournamentPermanentDeleteDialog,
} from "@/components/deletion/PermanentDeleteDialogs";
import { EventArchiveDialog, TournamentArchiveDialog } from "@/components/archive/ArchiveDialogs";
import {
  isArchivedRecord,
  isLegacyArchivedEvent,
  type LegacyEventRestoreStatus,
  isTournamentEffectivelyArchived,
  matchesArchiveFilter,
  type ArchiveFilter,
} from "@/lib/archive/filter";
import {
  archiveTournament,
  createTournament,
  deleteTournament,
  listTournaments,
  restoreTournament,
  type Tournament,
} from "@/services/tournament/tournaments.functions";
import {
  archiveEvent,
  createEvent,
  deleteEvent,
  listEvents,
  restoreEvent,
} from "@/services/events/events.functions";
import type { EventSummary } from "@/services/events/events.types";
import type { TournamentInput } from "@/services/tournament/tournaments.schema";
import { useWorkspaceAccess } from "@/hooks/useWorkspaceAccess";
import {
  canManageStructure,
  hasOrbiterEventGrant,
  orbiterGrantTournamentIds,
  isOrbiterView,
} from "@/services/academy/workspace-capabilities";
import type { EventInput } from "@/services/events/events.schema";
import {
  OWNERSHIP_FILTERS,
  OWNERSHIP_FILTER_LABELS,
  matchesOwnership,
  type OwnershipFilter,
} from "@/services/academy/cross-org-assignments";

function FilterSegment<T extends string>({
  label,
  values,
  value,
  getLabel,
  onChange,
}: {
  label: string;
  values: readonly T[];
  value: T;
  getLabel: (item: T) => string;
  onChange: (item: T) => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="shrink-0 type-caption-1 font-medium text-text-muted">{label}</span>
      <div
        className="flex min-w-0 items-center gap-0.5 rounded-lg bg-control p-0.5"
        role="group"
        aria-label={`${label} tournaments`}
      >
        {values.map((item) => {
          const active = value === item;
          return (
            <Button
              key={item}
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={active}
              onClick={() => onChange(item)}
              className={cn(
                "h-7 rounded-md px-2.5 font-medium",
                active && "bg-surface-0 text-foreground shadow-sm hover:bg-surface-0",
              )}
            >
              {getLabel(item)}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

export function ClassicTournamentsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const mode = useWorkspaceMode();
  const openTournament = (slug: string) =>
    mode.demo
      ? void navigate({ to: "/demo/tournaments/$slug", params: { slug } })
      : void navigate({ to: "/tournaments/$slug", params: { slug } });
  const openEvent = (id: string) =>
    mode.demo ? mode.onRestricted("Events") : void navigate({ to: "/events/$id", params: { id } });
  const list = useServerFn(listTournaments);
  const events = useServerFn(listEvents);
  const create = useServerFn(createTournament);
  const createEv = useServerFn(createEvent);
  const removeTournament = useServerFn(deleteTournament);
  const removeEvent = useServerFn(deleteEvent);
  const archiveT = useServerFn(archiveTournament);
  const restoreT = useServerFn(restoreTournament);
  const archiveEv = useServerFn(archiveEvent);
  const restoreEv = useServerFn(restoreEvent);

  const isMobile = useIsMobile();
  // The SAME page for owners, admins and Arbiters. Only the controls differ:
  // Arbiters never hold create/archive/delete, so those are not rendered.
  const { access } = useWorkspaceAccess();
  const orbiterTournamentIds = orbiterGrantTournamentIds(access);
  const canManage = canManageStructure(access);
  const isOrbiterMember = isOrbiterView(access);
  const [tipsOpen, setTipsOpen] = useContextualTipsAutoOpen("tournaments", canManage && !mode.demo);
  const tipsNode = (
    <ContextualTips
      screen="tournaments"
      context={{ canManage }}
      open={tipsOpen}
      onOpenChange={setTipsOpen}
    />
  );
  const { starred: starredKeys, toggle: toggleStar } = useStarredRows();
  const { positions, saveOrder } = useRowPositions();
  const [filter, setFilter] = useState<TournamentsFilter>("all");
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>("active");
  const [ownership, setOwnership] = useState<OwnershipFilter>("all");
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [openTournamentForm, setOpenTournamentForm] = useState(false);
  const [openEventForm, setOpenEventForm] = useState(false);
  const [tournamentToDelete, setTournamentToDelete] = useState<Tournament | null>(null);
  const [eventToDelete, setEventToDelete] = useState<{ id: string; name: string } | null>(null);
  const [tournamentToArchive, setTournamentToArchive] = useState<Tournament | null>(null);
  const [eventToArchive, setEventToArchive] = useState<{ id: string; name: string } | null>(null);

  // Debounced so typing issues one server search, not one per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setSearch(term), 250);
    return () => clearTimeout(t);
  }, [term]);

  // Archive is filtered on the client: a section's archive state depends on
  // its parent event, so the server returns every row matching the search.
  const tournamentsQuery = useQuery({
    queryKey: ["tournaments", search, "with-archived"],
    queryFn: () =>
      list({ data: { search: search || undefined, includeArchived: true, includeAssigned: true } }),
  });
  // Events matching the search — matched server-side on name + slug.
  const eventsQuery = useQuery({
    queryKey: ["events", "browser", search, "with-archived"],
    queryFn: () =>
      events({
        data: { search: search || undefined, includeArchived: true, includeAssigned: true },
      }),
  });
  // Parent lookup: gives a matched tournament its event header without an
  // extra request per row. One cached query, never one per tournament.
  const eventLookupQuery = useQuery({
    queryKey: ["events", "lookup"],
    queryFn: () => events({ data: { includeArchived: true, includeAssigned: true } }),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["tournaments"] });
    qc.invalidateQueries({ queryKey: ["events"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const createMut = useMutation({
    mutationFn: (v: TournamentInput) => create({ data: v }),
    onSuccess: (created) => {
      invalidate();
      toast.success("Tournament created");
      setOpenTournamentForm(false);
      if (created?.slug) {
        navigate({ to: "/tournaments/$slug", params: { slug: created.slug } });
      }
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const createEventMut = useMutation({
    mutationFn: (v: EventInput) => createEv({ data: v }),
    onSuccess: (created) => {
      invalidate();
      toast.success("Event created");
      setOpenEventForm(false);
      if (created?.id) {
        navigate({ to: "/events/$id", params: { id: created.id } });
      }
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const removeTournamentMut = useMutation({
    mutationFn: (input: { id: string; confirmation: string }) => removeTournament({ data: input }),
    onSuccess: () => {
      invalidate();
      setTournamentToDelete(null);
      toast.success("Tournament deleted");
    },
    // The dialog stays open on failure so the reason stays readable in place.
    onError: (e) => toastError(e, "We couldn't delete this tournament. Please try again."),
  });

  const removeEventMut = useMutation({
    mutationFn: (input: { id: string; confirmation: string }) => removeEvent({ data: input }),
    onSuccess: () => {
      invalidate();
      setEventToDelete(null);
      toast.success("Event deleted permanently");
    },
    onError: (e) => toastError(e, "We couldn't delete this event. Please try again."),
  });

  // Archive keeps every row and its data; only the list it appears in changes.
  const archiveTournamentMut = useMutation({
    mutationFn: (id: string) => archiveT({ data: { id } }),
    onSuccess: () => {
      invalidate();
      setTournamentToArchive(null);
      toast.success("Tournament archived");
    },
    onError: (e) => toastError(e, "We couldn't archive this tournament. Please try again."),
  });

  const restoreTournamentMut = useMutation({
    mutationFn: (id: string) => restoreT({ data: { id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Tournament restored");
    },
    onError: (e) => toastError(e, "We couldn't restore this tournament. Please try again."),
  });

  const archiveEventMut = useMutation({
    mutationFn: (id: string) => archiveEv({ data: { id } }),
    onSuccess: () => {
      invalidate();
      setEventToArchive(null);
      toast.success("Event archived");
    },
    onError: (e) => toastError(e, "We couldn't archive this event. Please try again."),
  });

  const [legacyRestore, setLegacyRestore] = useState<{ id: string; name: string } | null>(null);
  const restoreEventMut = useMutation({
    mutationFn: (v: { id: string; status?: LegacyEventRestoreStatus }) => restoreEv({ data: v }),
    onSuccess: () => {
      invalidate();
      setLegacyRestore(null);
      toast.success("Event restored");
    },
    onError: (e) => toastError(e, "We couldn't restore this event. Please try again."),
  });

  const allEvents = useMemo(() => eventLookupQuery.data ?? [], [eventLookupQuery.data]);
  // Legacy archived events lost their previous status: ask instead of guessing.
  const requestRestoreEvent = (ev: { id: string; name: string }) => {
    const full = allEvents.find((e) => e.id === ev.id);
    if (isLegacyArchivedEvent(full)) setLegacyRestore({ id: ev.id, name: ev.name });
    else restoreEventMut.mutate({ id: ev.id });
  };
  const hasAssigned = useMemo(
    () =>
      (tournamentsQuery.data ?? []).some((t) => t.assignment) ||
      allEvents.some((ev) => ev.assignment),
    [tournamentsQuery.data, allEvents],
  );
  // Brand-new workspace: list the read-only sample tournament instead of an
  // empty page. It disappears as soon as the first real tournament/event exists.
  const showSampleTournament =
    !mode.demo &&
    canManage &&
    tournamentsQuery.isSuccess &&
    eventLookupQuery.isSuccess &&
    archiveFilter === "active" &&
    search.trim() === "" &&
    (tournamentsQuery.data ?? []).length === 0 &&
    allEvents.length === 0;
  const tournaments: Tournament[] = useMemo(
    () =>
      (showSampleTournament ? [demoTournament()] : (tournamentsQuery.data ?? []))
        .filter((t) => matchesOwnership(t, ownership))
        // Sections of an archived event follow their parent, so they never
        // reappear as active standalone rows.
        .filter((t) =>
          matchesArchiveFilter(
            isTournamentEffectivelyArchived(
              t,
              t.event_id ? allEvents.find((ev) => ev.id === t.event_id) : null,
            ),
            archiveFilter,
          ),
        )
        // A tournament-only grant never exposes its parent event, so an
        // assigned tournament whose event is not visible is listed on its own
        // row (display copy only; the record itself is unchanged).
        .map((t) =>
          t.assignment && t.event_id && !allEvents.some((ev) => ev.id === t.event_id)
            ? { ...t, event_id: null }
            : t,
        ),
    [tournamentsQuery.data, ownership, allEvents, showSampleTournament, archiveFilter],
  );
  const matchedEvents = useMemo(
    () => (eventsQuery.data ?? []).filter((ev) => matchesOwnership(ev, ownership)),
    [eventsQuery.data, ownership],
  );

  const byEvent = useMemo(() => {
    const map = new Map<string, Tournament[]>();
    for (const t of tournaments) {
      if (!t.event_id) continue;
      const bucket = map.get(t.event_id);
      if (bucket) bucket.push(t);
      else map.set(t.event_id, [t]);
    }
    return map;
  }, [tournaments]);

  // event_id IS NULL — a fully independent tournament, shown on its own row.
  const standalone = useMemo(() => tournaments.filter((t) => !t.event_id), [tournaments]);

  const showEvents = filter === "all" || filter === "events";
  const showStandalone = filter === "all" || filter === "standalone";

  // Events on screen = events the search matched, plus the parents of matched
  // tournaments, so grouping survives a search over tournament names.
  const eventList = useMemo(() => {
    const byId = new Map<string, EventSummary>();
    for (const ev of matchedEvents) {
      if (matchesArchiveFilter(isArchivedRecord(ev), archiveFilter)) byId.set(ev.id, ev);
    }
    for (const eventId of byEvent.keys()) {
      if (byId.has(eventId)) continue;
      const parent = allEvents.find((ev) => ev.id === eventId);
      if (parent) byId.set(eventId, parent);
    }
    return [...byId.values()];
  }, [matchedEvents, allEvents, byEvent, archiveFilter]);

  // One list, newest first: events and standalone tournaments interleaved by
  // creation time instead of being split into two blocks.
  const rows = useMemo(() => {
    const items: Array<
      | { kind: "event"; key: string; createdAt: string; event: EventSummary }
      | { kind: "tournament"; key: string; createdAt: string; tournament: Tournament }
    > = [];
    if (showEvents) {
      for (const event of eventList) {
        items.push({ kind: "event", key: `event-${event.id}`, createdAt: event.created_at, event });
      }
    }
    if (showStandalone) {
      for (const tournament of standalone) {
        items.push({
          kind: "tournament",
          key: `tournament-${tournament.id}`,
          createdAt: tournament.created_at,
          tournament,
        });
      }
    }
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // Manual (dragged) order applies next, then starred rows pin to the top.
    const pinned = items.filter((item) => starredKeys.has(rowStarKey(item)));
    const rest = items.filter((item) => !starredKeys.has(rowStarKey(item)));
    return [
      ...applyManualOrder(pinned, rowStarKey, positions),
      ...applyManualOrder(rest, rowStarKey, positions),
    ];
  }, [eventList, standalone, showEvents, showStandalone, starredKeys, positions]);

  const loading = tournamentsQuery.isLoading || eventsQuery.isLoading;
  const error = tournamentsQuery.error ?? eventsQuery.error;
  const narrowed =
    search.trim() !== "" || archiveFilter !== "active" || filter !== "all" || ownership !== "all";
  const ownershipControl = hasAssigned ? (
    <FilterSegment
      label="Owner"
      values={OWNERSHIP_FILTERS}
      value={ownership}
      getLabel={(key) => OWNERSHIP_FILTER_LABELS[key]}
      onChange={setOwnership}
    />
  ) : null;
  // First-use only when the workspace holds neither tournaments nor events —
  // an event with no tournaments must still be listed.
  const firstUseEmpty = isFirstUseEmpty({
    loading,
    error: Boolean(error),
    narrowed,
    tournamentCount: tournaments.length,
    eventCount: eventList.length,
  });
  const noResults = !loading && !error && rows.length === 0 && !firstUseEmpty;

  if (isMobile) {
    return (
      <>
        <PlayingInList />
        <div
          data-tour="tournament-list"
          data-tournament-count={loading ? undefined : tournaments.length}
        >
          <MobileTournamentsList
            tournaments={tournaments}
            events={eventList}
            orbiterEventIds={[...access.eventIds, ...(access.assignedEventIds ?? [])]}
            orbiterTournamentIds={orbiterTournamentIds}
            loading={loading}
            search={term}
            onSearchChange={setTerm}
            archiveFilter={archiveFilter}
            onArchiveFilterChange={setArchiveFilter}
            showOwnership={hasAssigned}
            ownership={ownership}
            onOwnershipChange={setOwnership}
            starredKeys={starredKeys}
            onToggleStar={toggleStar}
            positions={positions}
            onReorder={mode.demo ? undefined : saveOrder}
            onNew={canManage ? () => setOpenTournamentForm(true) : undefined}
            onNewEvent={canManage ? () => setOpenEventForm(true) : undefined}
            onDeleteTournament={canManage ? (t) => setTournamentToDelete(t) : undefined}
            onDeleteEvent={canManage ? (ev) => setEventToDelete(ev) : undefined}
            onArchiveTournament={canManage ? (t) => setTournamentToArchive(t) : undefined}
            onRestoreTournament={canManage ? (t) => restoreTournamentMut.mutate(t.id) : undefined}
            onArchiveEvent={canManage ? (ev) => setEventToArchive(ev) : undefined}
            onRestoreEvent={canManage ? requestRestoreEvent : undefined}
          />
        </div>

        <TournamentForm
          open={openTournamentForm}
          onOpenChange={setOpenTournamentForm}
          onSubmit={(values) => createMut.mutateAsync(values).then(() => undefined)}
          submitting={createMut.isPending}
        />

        <EventFormDialog
          open={openEventForm}
          onOpenChange={setOpenEventForm}
          submitting={createEventMut.isPending}
          onSubmit={(values) => createEventMut.mutate(values)}
        />
        {tipsNode}

        <TournamentArchiveDialog
          target={tournamentToArchive}
          busy={archiveTournamentMut.isPending}
          onCancel={() => setTournamentToArchive(null)}
          onConfirm={() => {
            if (tournamentToArchive) archiveTournamentMut.mutate(tournamentToArchive.id);
          }}
        />

        <EventArchiveDialog
          target={eventToArchive}
          busy={archiveEventMut.isPending}
          onCancel={() => setEventToArchive(null)}
          onConfirm={() => {
            if (eventToArchive) archiveEventMut.mutate(eventToArchive.id);
          }}
        />

        <TournamentPermanentDeleteDialog
          target={tournamentToDelete}
          onCancel={() => setTournamentToDelete(null)}
          busy={removeTournamentMut.isPending}
          onConfirm={(confirmation) => {
            if (tournamentToDelete) {
              removeTournamentMut.mutate({ id: tournamentToDelete.id, confirmation });
            }
          }}
        />

        <EventPermanentDeleteDialog
          target={eventToDelete}
          onCancel={() => setEventToDelete(null)}
          busy={removeEventMut.isPending}
          onConfirm={(confirmation) => {
            if (eventToDelete) removeEventMut.mutate({ id: eventToDelete.id, confirmation });
          }}
        />
      </>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <PlayingInList />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-medium tracking-wide">TOURNAMENTS</h1>
        {!firstUseEmpty && canManage ? (
          <div className="flex gap-2">
            <TipsButton onClick={() => setTipsOpen(true)} />
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-2 rounded-lg px-3 text-primary type-subheadline"
              onClick={() => setOpenEventForm(true)}
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              New event
            </Button>
            <Button
              type="button"
              className="h-9 gap-2 rounded-lg px-3 type-subheadline"
              onClick={() => setOpenTournamentForm(true)}
              data-tour="create-tournament"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New tournament
            </Button>
          </div>
        ) : null}
      </div>

      {!firstUseEmpty ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <CenterTabBar<DesktopTournamentTab>
              variant="pill"
              label="Tournament type"
              value={archiveFilter === "archived" ? "archived" : filter}
              tabs={[
                { value: "all", label: "All", count: eventList.length + standalone.length },
                { value: "events", label: "Events", count: eventList.length },
                { value: "standalone", label: "Standalone", count: standalone.length },
                { value: "archived", label: "Archived" },
              ]}
              onChange={(tab) => {
                const next = desktopTournamentTabFilters(tab);
                setFilter(next.filter);
                setArchiveFilter(next.archiveFilter);
              }}
            />
          </div>
          <div
            className="flex w-full items-center gap-2 sm:w-auto"
            role="search"
            aria-label="Search and filter tournaments"
          >
            <FilterSearchInput
              id="tournaments-search"
              value={term}
              onChange={setTerm}
              placeholder="Search events or tournaments"
              label="Search events or tournaments"
              className="w-full sm:w-72 sm:flex-none"
            />
          </div>
          {ownershipControl}
        </div>
      ) : null}

      {firstUseEmpty ? <div className="mb-6 border-b border-hairline" /> : null}

      {error ? (
        <PanelError
          className="mb-4"
          message="Couldn't load tournaments. Please try again."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={tournamentsQuery.isFetching || eventsQuery.isFetching}
              onClick={() => {
                void tournamentsQuery.refetch();
                void eventsQuery.refetch();
              }}
            >
              Retry
            </Button>
          }
        />
      ) : null}

      {loading ? (
        <CardListSkeleton variant="tournament" count={4} label="Loading tournaments" />
      ) : null}

      <div
        data-tour="tournament-list"
        data-tournament-count={loading ? undefined : tournaments.length}
      >
        {firstUseEmpty && canManage ? (
          <TournamentsFirstUseEmpty
            onNewEvent={() => setOpenEventForm(true)}
            onAddTournament={() => setOpenTournamentForm(true)}
          />
        ) : null}

        {firstUseEmpty && isOrbiterMember ? (
          <p className="py-12 text-center type-subheadline text-text-muted">
            You'll see the events and tournaments you've been given access to here.
          </p>
        ) : null}

        {!loading && !firstUseEmpty ? (
          <ReorderableList
            items={rows}
            getKey={rowStarKey}
            isPinned={(row) => starredKeys.has(rowStarKey(row))}
            groupOf={(row) => (starredKeys.has(rowStarKey(row)) ? "starred" : "rest")}
            onReorder={mode.demo ? undefined : (keys) => saveOrder(keys)}
            handleLabel={(row) =>
              `Reorder ${row.kind === "event" ? row.event.name : row.tournament.name}`
            }
            renderItem={(row, dragActive) =>
              row.kind === "event" ? (
                <EventGroup
                  key={row.key}
                  event={row.event}
                  forceCollapsed={dragActive}
                  hasOrbiterGrant={hasOrbiterEventGrant(access, row.event.id)}
                  orbiterTournamentIds={orbiterTournamentIds}
                  tournaments={byEvent.get(row.event.id) ?? []}
                  emptyLabel={
                    search.trim() === ""
                      ? "No tournaments in this event."
                      : "No tournaments in this event match your search."
                  }
                  starred={starredKeys.has(starredRowKey("event", row.event.id))}
                  onToggleStar={() => toggleStar(starredRowKey("event", row.event.id))}
                  onOpenEvent={openEvent}
                  onOpenTournament={(slug) => openTournament(slug)}
                  onDeleteEvent={
                    canManage && !row.event.assignment
                      ? (ev) => setEventToDelete({ id: ev.id, name: ev.name })
                      : undefined
                  }
                  onDeleteTournament={
                    canManage && !row.event.assignment ? (t) => setTournamentToDelete(t) : undefined
                  }
                  onArchiveEvent={
                    canManage && !row.event.assignment
                      ? (ev) => setEventToArchive({ id: ev.id, name: ev.name })
                      : undefined
                  }
                  onRestoreEvent={
                    canManage && !row.event.assignment ? requestRestoreEvent : undefined
                  }
                  onArchiveTournament={
                    canManage && !row.event.assignment
                      ? (t) => setTournamentToArchive(t)
                      : undefined
                  }
                  onRestoreTournament={
                    canManage && !row.event.assignment
                      ? (t) => restoreTournamentMut.mutate(t.id)
                      : undefined
                  }
                />
              ) : (
                <StandaloneRow
                  key={row.key}
                  tournament={row.tournament}
                  hasOrbiterGrant={orbiterTournamentIds.includes(row.tournament.id)}
                  starred={starredKeys.has(starredRowKey("tournament", row.tournament.id))}
                  onToggleStar={() => toggleStar(starredRowKey("tournament", row.tournament.id))}
                  onOpen={(slug) => openTournament(slug)}
                  onDelete={
                    canManage && !row.tournament.assignment
                      ? (target) => setTournamentToDelete(target)
                      : undefined
                  }
                  onArchive={
                    canManage && !row.tournament.assignment
                      ? (target) => setTournamentToArchive(target)
                      : undefined
                  }
                  onRestore={
                    canManage && !row.tournament.assignment
                      ? (target) => restoreTournamentMut.mutate(target.id)
                      : undefined
                  }
                />
              )
            }
          />
        ) : null}
      </div>

      {noResults ? (
        <p className="py-12 text-center type-subheadline text-text-muted">
          No events or tournaments found.
        </p>
      ) : null}

      <TournamentForm
        open={openTournamentForm}
        onOpenChange={setOpenTournamentForm}
        submitting={createMut.isPending}
        onSubmit={(values) => createMut.mutate(values)}
      />

      <EventFormDialog
        open={openEventForm}
        onOpenChange={setOpenEventForm}
        submitting={createEventMut.isPending}
        onSubmit={(values) => createEventMut.mutate(values)}
      />
      {tipsNode}

      <TournamentArchiveDialog
        target={tournamentToArchive}
        busy={archiveTournamentMut.isPending}
        onCancel={() => setTournamentToArchive(null)}
        onConfirm={() => {
          if (tournamentToArchive) archiveTournamentMut.mutate(tournamentToArchive.id);
        }}
      />

      <EventArchiveDialog
        target={eventToArchive}
        busy={archiveEventMut.isPending}
        onCancel={() => setEventToArchive(null)}
        onConfirm={() => {
          if (eventToArchive) archiveEventMut.mutate(eventToArchive.id);
        }}
      />

      <TournamentPermanentDeleteDialog
        target={tournamentToDelete}
        onCancel={() => setTournamentToDelete(null)}
        busy={removeTournamentMut.isPending}
        onConfirm={(confirmation) => {
          if (tournamentToDelete) {
            removeTournamentMut.mutate({ id: tournamentToDelete.id, confirmation });
          }
        }}
      />

      <LegacyEventRestoreDialog
        eventName={legacyRestore?.name ?? null}
        open={legacyRestore !== null}
        pending={restoreEventMut.isPending}
        onOpenChange={(o) => !o && setLegacyRestore(null)}
        onConfirm={(status) =>
          legacyRestore && restoreEventMut.mutate({ id: legacyRestore.id, status })
        }
      />

      <EventPermanentDeleteDialog
        target={eventToDelete}
        onCancel={() => setEventToDelete(null)}
        busy={removeEventMut.isPending}
        onConfirm={(confirmation) => {
          if (eventToDelete) removeEventMut.mutate({ id: eventToDelete.id, confirmation });
        }}
      />
    </div>
  );
}
