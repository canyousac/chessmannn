// Tournaments — mobile presentation.
//
// Renders the real tournaments returned by listTournaments (grouped by their
// real event, when they belong to one). Search and the Active/Archived/All
// filter are owned by the page and answered server-side by the same functions
// desktop uses; the lifecycle buckets below are presentation state only.
// Archive/restore go through the page's shared mutations and dialogs — there is
// no separate mobile archive or delete path.

import { isArchivedRecord } from "@/lib/archive/filter";
import { OrbiterBadge, StarToggle, assignmentMeta } from "@/components/classic/TournamentsBrowser";
import { applyManualOrder, starredRowKey } from "@/lib/tournaments/starred";
import { EventCardContents } from "@/components/tournaments/EventCardContents";
import { ReorderableList } from "@/components/classic/ReorderableList";

function mobileRowKey(
  row:
    { kind: "event"; event: { id: string } } | { kind: "tournament"; tournament: { id: string } },
): string {
  return starredRowKey(row.kind, row.kind === "event" ? row.event.id : row.tournament.id);
}
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  Check,
  Folder,
  FolderPlus,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react";

import { RowActions } from "@/components/common/RowActions";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

import { Button } from "@/components/ui/button";
import { FilterPopoverButton, FilterSearchInput } from "@/components/common/filter-toolbar";
import { Skeleton } from "@/components/ui/skeleton";
import { CenterPill } from "@/components/registration/center/CenterShell";
import {
  MobileCard,
  MobileEmpty,
  MobileLargeTitle,
  MobilePage,
} from "@/components/mobile/mobile-ui";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import type { EventSummary } from "@/services/events/events.types";
import { cn } from "@/lib/utils";
import {
  getTournamentDisplayBadge,
  resolveTournamentLifecycleDisplay,
} from "@/lib/tournaments/display-status";
import { ARCHIVE_FILTERS, ARCHIVE_FILTER_LABELS, type ArchiveFilter } from "@/lib/archive/filter";
import {
  OWNERSHIP_FILTERS,
  OWNERSHIP_FILTER_LABELS,
  type OwnershipFilter,
} from "@/services/academy/cross-org-assignments";

type StatusFilter = "all" | "upcoming" | "ongoing" | "completed";
type TypeFilter = "all" | "events" | "standalone";

const PAIRING_LABELS: Record<string, string> = {
  dutch_swiss: "Swiss",
  round_robin: "Round robin",
  manual: "Manual pairing",
};

function bucketOf(tournament: Tournament): Exclude<StatusFilter, "all"> {
  // Bucketing follows the lifecycle, never the visibility chip: an offline
  // tournament still belongs to its real ongoing/completed group.
  const lifecycle = resolveTournamentLifecycleDisplay(tournament);
  if (lifecycle === "running") return "ongoing";
  if (lifecycle === "closed") return "completed";
  return "upcoming";
}

function statusOf(tournament: Tournament) {
  const { label, tone } = getTournamentDisplayBadge(tournament);
  return { label, tone: tone === "muted" ? ("neutral" as const) : tone };
}

function formatDates(tournament: Tournament): string | null {
  if (!tournament.start_date) return null;
  const start = new Date(tournament.start_date).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
  if (!tournament.end_date || tournament.end_date === tournament.start_date) return start;
  const end = new Date(tournament.end_date).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
  return `${start} – ${end}`;
}

function formatEventDay(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export interface MobileTournamentsListProps {
  tournaments: Tournament[];
  events: EventSummary[];
  /** Badge context only: live event-level grants, independent of home role. */
  orbiterEventIds?: readonly string[];
  orbiterTournamentIds?: readonly string[];
  loading: boolean;
  /** Search box value; the page debounces it into the server query. */
  search: string;
  onSearchChange: (next: string) => void;
  archiveFilter: ArchiveFilter;
  onArchiveFilterChange: (next: ArchiveFilter) => void;
  /** Omitted for roles that cannot create tournaments (Arbiters). */
  onNew?: () => void;
  /** Opens the same New event dialog as desktop; omitted for Arbiters. */
  onNewEvent?: () => void;
  /** Shared with desktop: opens the same confirmation dialog + server action. */
  onDeleteTournament?: (tournament: Tournament) => void;
  onDeleteEvent?: (event: { id: string; name: string }) => void;
  onArchiveTournament?: (tournament: Tournament) => void;
  onRestoreTournament?: (tournament: Tournament) => void;
  onArchiveEvent?: (event: { id: string; name: string }) => void;
  onRestoreEvent?: (event: { id: string; name: string }) => void;
  /** Desktop parity: owner scope lives inside the same filter popover. */
  showOwnership?: boolean;
  ownership?: OwnershipFilter;
  onOwnershipChange?: (next: OwnershipFilter) => void;
  /** Starred top-level rows pin to the top of the list. */
  starredKeys?: ReadonlySet<string>;
  onToggleStar?: (key: string) => void;
  /** The user's manual row order (drag to reorder). */
  positions?: ReadonlyMap<string, number>;
  onReorder?: (keys: string[]) => void;
}

export function MobileTournamentsList({
  tournaments,
  events,
  orbiterEventIds = [],
  orbiterTournamentIds = [],
  loading,
  search,
  onSearchChange,
  archiveFilter,
  onArchiveFilterChange,
  onNew,
  onNewEvent,
  onDeleteTournament,
  onDeleteEvent,
  onArchiveTournament,
  onRestoreTournament,
  onArchiveEvent,
  onRestoreEvent,
  showOwnership,
  ownership,
  onOwnershipChange,
  starredKeys,
  onToggleStar,
  positions,
  onReorder,
}: MobileTournamentsListProps) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");

  const matchesType = (t: Tournament, type: TypeFilter) =>
    type === "all" || (type === "events" ? Boolean(t.event_id) : !t.event_id);

  // Counts reflect the other active dimension, so they always match what a tap shows.
  const typeCounts = useMemo(() => {
    const base = tournaments.filter((t) => filter === "all" || bucketOf(t) === filter);
    return {
      all: base.length,
      events: base.filter((t) => t.event_id).length,
      standalone: base.filter((t) => !t.event_id).length,
    };
  }, [tournaments, filter]);

  const counts = useMemo(() => {
    const base = tournaments.filter((t) => matchesType(t, typeFilter));
    return {
      all: base.length,
      upcoming: base.filter((t) => bucketOf(t) === "upcoming").length,
      ongoing: base.filter((t) => bucketOf(t) === "ongoing").length,
      completed: base.filter((t) => bucketOf(t) === "completed").length,
    };
  }, [tournaments, typeFilter]);

  const visible = useMemo(
    () =>
      tournaments
        .filter((t) => filter === "all" || bucketOf(t) === filter)
        .filter((t) => matchesType(t, typeFilter)),
    [tournaments, filter, typeFilter],
  );

  // One list, newest first: event cards and standalone tournament cards
  // interleaved by creation time. Event cards come from the events the page
  // resolved, so an archived event still shows even when no tournament matched.
  const rows = useMemo(() => {
    const byEvent = new Map<string, Tournament[]>();
    for (const tournament of visible) {
      if (!tournament.event_id) continue;
      const bucket = byEvent.get(tournament.event_id);
      if (bucket) bucket.push(tournament);
      else byEvent.set(tournament.event_id, [tournament]);
    }

    const items: Array<
      | { kind: "event"; key: string; createdAt: string; event: EventSummary }
      | { kind: "tournament"; key: string; createdAt: string; tournament: Tournament }
    > = [];
    if (typeFilter !== "standalone") {
      for (const event of events) {
        items.push({ kind: "event", key: `event-${event.id}`, createdAt: event.created_at, event });
      }
    }
    for (const tournament of visible) {
      if (tournament.event_id) continue;
      items.push({
        kind: "tournament",
        key: `tournament-${tournament.id}`,
        createdAt: tournament.created_at,
        tournament,
      });
    }
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // Manual (dragged) order applies next, then starred rows pin to the top.
    const pinned = items.filter((item) => starredKeys?.has(mobileRowKey(item)));
    const rest = items.filter((item) => !starredKeys?.has(mobileRowKey(item)));
    const ordered = [
      ...(positions ? applyManualOrder(pinned, mobileRowKey, positions) : pinned),
      ...(positions ? applyManualOrder(rest, mobileRowKey, positions) : rest),
    ];
    return { items: ordered, byEvent };
  }, [visible, events, typeFilter, starredKeys, positions]);

  const searching = search.trim() !== "" || archiveFilter !== "active";

  return (
    <MobilePage className="space-y-4">
      <MobileLargeTitle
        title="Tournaments"
        subtitle="Everything you're running, grouped by event."
        action={
          onNew || onNewEvent ? (
            <div className="flex items-center gap-2">
              {onNewEvent ? (
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="New event"
                  className="size-10 rounded-full text-primary"
                  onClick={onNewEvent}
                >
                  <FolderPlus className="size-5" aria-hidden />
                </Button>
              ) : null}
              {onNew ? (
                <Button
                  type="button"
                  size="icon"
                  aria-label="New tournament"
                  data-tour="create-tournament"
                  className="size-10 rounded-full"
                  onClick={onNew}
                >
                  <Plus className="size-5" aria-hidden />
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

      <div
        role="search"
        aria-label="Search and filter tournaments"
        className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2"
      >
        <FilterSearchInput
          id="mobile-tournaments-search"
          value={search}
          onChange={onSearchChange}
          placeholder="Search events or tournaments"
          label="Search events or tournaments"
        />
        <TournamentFilters
          status={filter}
          type={typeFilter}
          archive={archiveFilter}
          statusCounts={counts}
          typeCounts={typeCounts}
          onStatusChange={setFilter}
          onTypeChange={setTypeFilter}
          onArchiveChange={onArchiveFilterChange}
          showOwnership={showOwnership}
          ownership={ownership}
          onOwnershipChange={onOwnershipChange}
        />
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-card" />
          <Skeleton className="h-24 rounded-card" />
        </div>
      ) : rows.items.length === 0 ? (
        <MobileEmpty
          title={searching ? "No events or tournaments found." : "No tournaments yet"}
          description={
            searching
              ? "Try another search term, or switch between Active, Archived and All."
              : onNew
                ? "Create your first tournament to start adding players and pairing rounds."
                : "You'll see the events and tournaments you've been given access to here."
          }
          action={
            searching || !onNew ? null : (
              <Button type="button" onClick={onNew} data-tour="create-tournament">
                <Plus className="mr-1.5 size-4" aria-hidden />
                New tournament
              </Button>
            )
          }
        />
      ) : (
        <ReorderableList
          className="min-w-0 space-y-3"
          items={rows.items}
          getKey={mobileRowKey}
          isPinned={(row) => Boolean(starredKeys?.has(mobileRowKey(row)))}
          groupOf={(row) => (starredKeys?.has(mobileRowKey(row)) ? "starred" : "rest")}
          onReorder={onReorder}
          handleLabel={(row) =>
            `Reorder ${row.kind === "event" ? row.event.name : row.tournament.name}`
          }
          renderItem={(row, dragActive) =>
            row.kind === "event" ? (
              <MobileEventCard
                key={row.key}
                collapsed={dragActive}
                event={row.event}
                starred={Boolean(starredKeys?.has(starredRowKey("event", row.event.id)))}
                onToggleStar={
                  onToggleStar
                    ? () => onToggleStar(starredRowKey("event", row.event.id))
                    : undefined
                }
                hasOrbiterGrant={orbiterEventIds.includes(row.event.id)}
                orbiterTournamentIds={orbiterTournamentIds}
                tournaments={rows.byEvent.get(row.event.id) ?? []}
                {...(row.event.assignment
                  ? {}
                  : {
                      onDeleteEvent,
                      onDeleteTournament,
                      onArchiveEvent,
                      onRestoreEvent,
                      onArchiveTournament,
                      onRestoreTournament,
                    })}
              />
            ) : (
              <MobileTournamentCard
                key={row.key}
                tournament={row.tournament}
                starred={Boolean(starredKeys?.has(starredRowKey("tournament", row.tournament.id)))}
                onToggleStar={
                  onToggleStar
                    ? () => onToggleStar(starredRowKey("tournament", row.tournament.id))
                    : undefined
                }
                hasOrbiterGrant={orbiterTournamentIds.includes(row.tournament.id)}
                {...(row.tournament.assignment
                  ? {}
                  : {
                      onDelete: onDeleteTournament,
                      onArchive: onArchiveTournament,
                      onRestore: onRestoreTournament,
                    })}
              />
            )
          }
        />
      )}
    </MobilePage>
  );
}

/** Archive / Restore pair — the same words mobile and desktop. */
function ArchiveMenuItems({
  archived,
  onArchive,
  onRestore,
  label,
}: {
  archived: boolean;
  onArchive?: () => void;
  onRestore?: () => void;
  label: string;
}) {
  if (archived) {
    return onRestore ? (
      <DropdownMenuItem onSelect={onRestore}>
        <ArchiveRestore className="size-4" aria-hidden />
        Restore {label}
      </DropdownMenuItem>
    ) : null;
  }
  return onArchive ? (
    <DropdownMenuItem onSelect={onArchive}>
      <Archive className="size-4" aria-hidden />
      Archive {label}
    </DropdownMenuItem>
  ) : null;
}

const STATUS_OPTIONS: readonly { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "upcoming", label: "Upcoming" },
  { value: "ongoing", label: "Ongoing" },
  { value: "completed", label: "Completed" },
];

const ARCHIVE_OPTIONS: readonly { value: ArchiveFilter; label: string }[] = ARCHIVE_FILTERS.map(
  (value) => ({ value, label: ARCHIVE_FILTER_LABELS[value] }),
);

const TYPE_FILTER_OPTIONS: readonly { value: TypeFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "events", label: "Events" },
  { value: "standalone", label: "Standalone" },
];

function TournamentFilters({
  status,
  type,
  archive,
  statusCounts,
  typeCounts,
  onStatusChange,
  onTypeChange,
  onArchiveChange,
  showOwnership,
  ownership,
  onOwnershipChange,
}: {
  status: StatusFilter;
  type: TypeFilter;
  archive: ArchiveFilter;
  statusCounts: Record<StatusFilter, number>;
  typeCounts: Record<TypeFilter, number>;
  onStatusChange: (next: StatusFilter) => void;
  onTypeChange: (next: TypeFilter) => void;
  onArchiveChange: (next: ArchiveFilter) => void;
  showOwnership?: boolean;
  ownership?: OwnershipFilter;
  onOwnershipChange?: (next: OwnershipFilter) => void;
}) {
  const ownerValue: OwnershipFilter = ownership ?? "all";
  const activeCount =
    Number(status !== "all") +
    Number(type !== "all") +
    Number(archive !== "active") +
    Number(showOwnership && ownerValue !== "all");
  const clearDisabled =
    status === "all" &&
    type === "all" &&
    archive === "active" &&
    (!showOwnership || ownerValue === "all");
  return (
    <FilterPopoverButton
      label="Filter tournaments"
      activeCount={activeCount}
      contentClassName="w-[min(19rem,calc(100vw-2rem))]"
    >
      <p className="type-subheadline font-semibold">Filters</p>
      <FilterOptions
        label="Show"
        options={ARCHIVE_OPTIONS}
        value={archive}
        onChange={onArchiveChange}
      />
      <FilterOptions
        label="Status"
        options={STATUS_OPTIONS.map((option) => ({
          ...option,
          label: `${option.label} (${statusCounts[option.value]})`,
        }))}
        value={status}
        onChange={onStatusChange}
      />
      <FilterOptions
        label="Type"
        options={TYPE_FILTER_OPTIONS.map((option) => ({
          ...option,
          label: `${option.label} (${typeCounts[option.value]})`,
        }))}
        value={type}
        onChange={onTypeChange}
      />
      {showOwnership && onOwnershipChange ? (
        <FilterOptions
          label="Owner"
          options={OWNERSHIP_FILTERS.map((value) => ({
            value,
            label: OWNERSHIP_FILTER_LABELS[value],
          }))}
          value={ownerValue}
          onChange={onOwnershipChange}
        />
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={clearDisabled}
        onClick={() => {
          onStatusChange("all");
          onTypeChange("all");
          onArchiveChange("active");
          if (showOwnership && onOwnershipChange) onOwnershipChange("all");
        }}
      >
        Clear filters
      </Button>
    </FilterPopoverButton>
  );
}

function FilterOptions<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="type-caption-1 font-medium text-text-muted">{label}</p>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label={label}>
        {options.map((option) => (
          <Button
            key={option.value}
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={value === option.value}
            className={cn("min-w-0 justify-start", value === option.value && "bg-accent")}
            onClick={() => onChange(option.value)}
          >
            <Check className={cn("size-4 shrink-0", value !== option.value && "invisible")} />
            <span className="truncate">{option.label}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function MobileEventCard({
  event,
  hasOrbiterGrant,
  orbiterTournamentIds,
  tournaments,
  starred = false,
  onToggleStar,
  onDeleteEvent,
  onDeleteTournament,
  onArchiveEvent,
  onRestoreEvent,
  onArchiveTournament,
  onRestoreTournament,
  collapsed = false,
}: {
  event: EventSummary;
  hasOrbiterGrant: boolean;
  /** Presentation only: hides nested tournaments while a reorder drag is active. */
  collapsed?: boolean;
  /** Star pins this event to the top of the list. */
  starred?: boolean;
  onToggleStar?: () => void;
  orbiterTournamentIds: readonly string[];
  tournaments: Tournament[];
  onDeleteEvent?: (event: { id: string; name: string }) => void;
  onDeleteTournament?: (tournament: Tournament) => void;
  onArchiveEvent?: (event: { id: string; name: string }) => void;
  onRestoreEvent?: (event: { id: string; name: string }) => void;
  onArchiveTournament?: (tournament: Tournament) => void;
  onRestoreTournament?: (tournament: Tournament) => void;
}) {
  const eventId = event.id;
  const eventName = event.name;
  const eventDay = formatEventDay(event.start_date);
  const target = { id: eventId, name: eventName };
  // One badge per granted scope: the event header owns it, so nested rows that
  // the same grant already covers stay plain.
  const eventShowsBadge = Boolean(event.assignment || hasOrbiterGrant);
  const showTournamentBadge = (t: Tournament) =>
    !eventShowsBadge && (Boolean(t.assignment) || orbiterTournamentIds.includes(t.id));

  const metadata = [
    isArchivedRecord(event) ? "Archived event" : "Event",
    `${tournaments.length} tournament${tournaments.length === 1 ? "" : "s"}`,
    event.venue ?? null,
    eventDay,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <MobileCard className="min-w-0 overflow-hidden">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center">
        <Link
          to="/events/$id"
          params={{ id: eventId }}
          className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-3 px-4 py-3.5"
        >
          <Folder className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
          <div className="min-w-0">
            <p className="flex min-w-0 items-center gap-2 text-[0.9375rem] font-semibold">
              <span className="truncate">{eventName}</span>
              {event.assignment || hasOrbiterGrant ? (
                <OrbiterBadge assignment={event.assignment} />
              ) : null}
            </p>
            <p className="mt-1 text-[0.8125rem] leading-snug text-text-secondary">
              {event.assignment ? `${assignmentMeta(event.assignment, false)} · ` : null}
              {metadata}
            </p>
          </div>
        </Link>
        {onToggleStar || onDeleteEvent || onArchiveEvent || onRestoreEvent ? (
          <div className="flex items-center gap-1 pr-1">
            {onToggleStar ? (
              <StarToggle starred={starred} onToggle={onToggleStar} name={eventName} />
            ) : null}
            {onDeleteEvent || onArchiveEvent || onRestoreEvent ? (
              <RowActions label={`Actions for ${eventName}`}>
                <ArchiveMenuItems
                  archived={isArchivedRecord(event)}
                  onArchive={onArchiveEvent ? () => onArchiveEvent(target) : undefined}
                  onRestore={onRestoreEvent ? () => onRestoreEvent(target) : undefined}
                  label="event"
                />
                {onDeleteEvent ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => onDeleteEvent(target)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                      Delete event
                    </DropdownMenuItem>
                  </>
                ) : null}
              </RowActions>
            ) : null}
          </div>
        ) : null}
      </div>
      <EventCardContents open={!collapsed}>
        <div className="border-t border-hairline">
          {tournaments.map((tournament) => (
            <div
              key={tournament.id}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center border-b border-hairline last:border-0"
            >
              <Link
                to="/tournaments/$slug"
                params={{ slug: tournament.slug }}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5"
              >
                <div className="min-w-0 pl-7">
                  <p className="flex min-w-0 items-center gap-2 text-[0.9375rem] font-semibold">
                    <span className="truncate">{tournament.name}</span>
                    {showTournamentBadge(tournament) ? (
                      <OrbiterBadge assignment={tournament.assignment} />
                    ) : null}
                  </p>
                  <p className="mt-1 truncate text-[0.8125rem] text-text-secondary">
                    {tournament.num_rounds} round{tournament.num_rounds === 1 ? "" : "s"} ·{" "}
                    {tournament.player_count ?? 0} player{tournament.player_count === 1 ? "" : "s"}
                  </p>
                </div>
                <CenterPill tone={statusOf(tournament).tone}>
                  {statusOf(tournament).label}
                </CenterPill>
              </Link>
            </div>
          ))}
        </div>
      </EventCardContents>
    </MobileCard>
  );
}

function MobileTournamentCard({
  tournament,
  hasOrbiterGrant = false,
  starred = false,
  onToggleStar,
  onDelete,
  onArchive,
  onRestore,
}: {
  tournament: Tournament;
  hasOrbiterGrant?: boolean;
  /** Star pins this tournament to the top of the list. */
  starred?: boolean;
  onToggleStar?: () => void;
  onDelete?: (tournament: Tournament) => void;
  onArchive?: (tournament: Tournament) => void;
  onRestore?: (tournament: Tournament) => void;
}) {
  const dates = formatDates(tournament);
  const hasActions = Boolean(onDelete || onArchive || onRestore);
  return (
    <MobileCard>
      <div className="flex min-w-0 items-start">
        <Link
          to="/tournaments/$slug"
          params={{ slug: tournament.slug }}
          className="block min-h-16 min-w-0 flex-1 px-4 py-3.5"
        >
          <p className="flex min-w-0 flex-wrap items-center gap-2 text-[1rem] leading-snug font-semibold tracking-[-0.01em]">
            <span className="min-w-0">{tournament.name}</span>
            {tournament.assignment || hasOrbiterGrant ? (
              <OrbiterBadge assignment={tournament.assignment} />
            ) : null}
          </p>
          <p className="mt-1.5 truncate text-[0.8125rem] text-text-secondary">
            {tournament.assignment ? `${assignmentMeta(tournament.assignment)} · ` : null}
            <span className="text-text-muted">Standalone</span> ·{" "}
            {PAIRING_LABELS[tournament.pairing_system] ?? tournament.pairing_system} ·{" "}
            {tournament.num_rounds} round{tournament.num_rounds === 1 ? "" : "s"}
            {typeof tournament.player_count === "number"
              ? ` · ${tournament.player_count} player${tournament.player_count === 1 ? "" : "s"}`
              : ""}
          </p>
          {dates || tournament.venue ? (
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-hairline pt-3 text-[0.8125rem] text-text-secondary">
              {dates ? (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="size-3.5 shrink-0" aria-hidden />
                  {dates}
                </span>
              ) : null}
              {tournament.venue ? (
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{tournament.venue}</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </Link>
        <div className="flex shrink-0 items-center gap-1 py-3.5 pr-2">
          {onToggleStar ? (
            <StarToggle starred={starred} onToggle={onToggleStar} name={tournament.name} />
          ) : null}
          <CenterPill tone={statusOf(tournament).tone}>{statusOf(tournament).label}</CenterPill>
          {hasActions ? (
            <RowActions label={`Actions for ${tournament.name}`}>
              <ArchiveMenuItems
                archived={isArchivedRecord(tournament)}
                onArchive={onArchive ? () => onArchive(tournament) : undefined}
                onRestore={onRestore ? () => onRestore(tournament) : undefined}
                label="tournament"
              />
              {onDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => onDelete(tournament)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                    Delete tournament
                  </DropdownMenuItem>
                </>
              ) : null}
            </RowActions>
          ) : null}
        </div>
      </div>
    </MobileCard>
  );
}
