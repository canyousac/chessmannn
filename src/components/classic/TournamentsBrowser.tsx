/**
 * Tournaments browser — the single entry point for tournaments and their
 * optional event grouping.
 *
 * A tournament is the atomic operational unit: it works with `event_id = NULL`
 * (rendered as a standalone row) exactly as it does when attached to an event
 * (rendered nested under the event group). Grouping is display state only; no
 * tournament data lives on the event.
 */
import { isArchivedRecord } from "@/lib/archive/filter";
import { useState } from "react";
import { EventCardContents } from "@/components/tournaments/EventCardContents";
import { Archive, ArchiveRestore, ChevronDown, Folder, Star, Trash2, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import { RowActions } from "@/components/common/RowActions";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import type { EventSummary } from "@/services/events/events.types";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import { resolveTournamentLifecycleDisplay } from "@/lib/tournaments/display-status";
import { permissionSummary, type AssignmentInfo } from "@/services/academy/cross-org-assignments";

/** Marks a record reached through an active Arbiter grant. */
export function OrbiterBadge({ assignment }: { assignment?: AssignmentInfo | null }) {
  return (
    <span
      className="shrink-0 rounded-md bg-info/15 px-2 py-0.5 type-caption-2 font-medium text-info"
      title={assignment ? `Arbiter for ${assignment.hostName}` : "Arbiter access"}
      data-testid="orbiter-badge"
    >
      Arbiter
    </span>
  );
}

/** "Host: Player B Academy · Players, Rounds" */
export function assignmentMeta(assignment: AssignmentInfo, withPermissions = true): string {
  const parts = [`Host: ${assignment.hostName}`];
  if (withPermissions && assignment.permissions.length > 0) {
    parts.push(permissionSummary(assignment.permissions));
  }
  return parts.join(" \u00b7 ");
}

export type TournamentsFilter = "all" | "events" | "standalone";

const EVENT_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  running: "Running",
  completed: "Completed",
  archived: "Archived",
};

/** Amber = live/《in progress》, emerald = open to the public, neutral otherwise. */
function badgeTone(label: string): string {
  switch (label) {
    case "Published":
    case "Registration":
    case "Registration open":
      return "bg-warning/15 text-warning";
    case "Running":
      return "bg-success/15 text-success";
    default:
      return "bg-surface-2 text-text-secondary";
  }
}

export function StatusBadge({ label }: { label: string }) {
  return (
    <span className={cn("rounded-md px-2.5 py-1 type-caption-1 font-medium", badgeTone(label))}>
      {label}
    </span>
  );
}

/** Pin toggle for top-level rows; starred rows stay at the top of the list. */
export function StarToggle({
  starred,
  onToggle,
  name,
}: {
  starred: boolean;
  onToggle: () => void;
  name: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={starred}
      aria-label={starred ? `Unstar ${name}` : `Star ${name}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={cn(
        "grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full transition-colors hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        starred ? "text-warning" : "text-text-secondary",
      )}
    >
      <Star className={cn("h-5 w-5", starred && "fill-current")} aria-hidden="true" />
    </button>
  );
}

export function formatDay(value?: string | null): string | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const PAIRING_LABELS: Record<string, string> = {
  dutch_swiss: "Swiss",
  round_robin: "Round robin",
  manual: "Manual",
};

/** Standalone meta line: "Standalone · Oct 25, 2026 · Swiss, 5 rounds". */
function standaloneMeta(t: Tournament): string {
  const parts = ["Standalone"];
  const day = formatDay(t.start_date);
  if (isArchivedRecord(t)) {
    // Archived is an organizer action, not a completed run — say so plainly.
    const on = formatDay(t.archived_at?.slice(0, 10) ?? null);
    parts.push(on ? `Archived ${on}` : "Archived");
  } else if (resolveTournamentLifecycleDisplay(t) === "closed") {
    parts.push(day ? `Completed ${day}` : "Completed");
  } else if (day) {
    parts.push(day);
  }
  parts.push(`${PAIRING_LABELS[t.pairing_system] ?? t.pairing_system}, ${t.num_rounds} rounds`);
  return parts.join(" \u00b7 ");
}

/** Archive / Restore menu item pair — the same words on every surface. */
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
        <ArchiveRestore className="mr-2 h-4 w-4" />
        Restore {label}
      </DropdownMenuItem>
    ) : null;
  }
  return onArchive ? (
    <DropdownMenuItem onSelect={onArchive}>
      <Archive className="mr-2 h-4 w-4" />
      Archive {label}
    </DropdownMenuItem>
  ) : null;
}

export function EventGroup({
  event,
  hasOrbiterGrant = false,
  orbiterTournamentIds = [],
  tournaments,
  onOpenEvent,
  onOpenTournament,
  onDeleteEvent,
  onDeleteTournament,
  onArchiveEvent,
  onRestoreEvent,
  onArchiveTournament,
  onRestoreTournament,
  emptyLabel = "No tournaments in this event.",
  starred = false,
  onToggleStar,
  forceCollapsed = false,
}: {
  event: EventSummary;
  /** Presentation only; resolved from the workspace's live event-level grants. */
  hasOrbiterGrant?: boolean;
  /** Presentation only; tournaments reached through a live Arbiter grant. */
  orbiterTournamentIds?: readonly string[];
  tournaments: Tournament[];
  onOpenEvent: (id: string) => void;
  onOpenTournament: (slug: string) => void;
  onDeleteEvent?: (event: EventSummary) => void;
  onDeleteTournament?: (tournament: Tournament) => void;
  onArchiveEvent?: (event: EventSummary) => void;
  onRestoreEvent?: (event: EventSummary) => void;
  onArchiveTournament?: (tournament: Tournament) => void;
  onRestoreTournament?: (tournament: Tournament) => void;
  /** Shown when the group has no visible tournaments (e.g. while searching). */
  emptyLabel?: string;
  /** Star pins this event to the top of the list. */
  starred?: boolean;
  onToggleStar?: () => void;
  /** Presentation only: every group folds shut while a drag is active so rows
   * line up at one short height; the expanded state itself is kept. */
  forceCollapsed?: boolean;
}) {
  const [expanded, setExpanded] = useState(true);
  const isOpen = expanded && !forceCollapsed;
  const day = formatDay(event.start_date);
  // One badge per granted scope: when the event header carries it, the nested
  // rows reached through that same grant stay plain.
  const eventShowsBadge = Boolean(event.assignment || hasOrbiterGrant);
  const showTournamentBadge = (t: Tournament) =>
    !eventShowsBadge && (Boolean(t.assignment) || orbiterTournamentIds.includes(t.id));

  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-hairline bg-surface-0">
      <div className="flex w-full items-center justify-between gap-3 px-5 py-4">
        <button
          type="button"
          onClick={() => onOpenEvent(event.id)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Folder className="h-[18px] w-[18px] shrink-0 text-info" aria-hidden="true" />
          <div className="min-w-0">
            <p className="flex min-w-0 items-center gap-2 text-[15px] font-medium tracking-wide">
              <span className="truncate">{event.name.toUpperCase()}</span>
              {event.assignment || hasOrbiterGrant ? (
                <OrbiterBadge assignment={event.assignment} />
              ) : null}
            </p>
            <p className="mt-0.5 truncate type-caption-1 text-text-secondary">
              {[
                "Event",
                `${tournaments.length} tournaments`,
                event.assignment ? assignmentMeta(event.assignment, false) : null,
                event.venue ?? null,
                day,
              ]
                .filter(Boolean)
                .join(" \u00b7 ")}
            </p>
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-3">
          {onToggleStar ? (
            <StarToggle starred={starred} onToggle={onToggleStar} name={event.name} />
          ) : null}
          <StatusBadge label={EVENT_STATUS_LABELS[event.status] ?? event.status} />
          <button
            type="button"
            aria-label={isOpen ? `Collapse ${event.name}` : `Expand ${event.name}`}
            aria-expanded={isOpen}
            onClick={() => setExpanded((v) => !v)}
            className="rounded-md p-1 hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown
              className={cn(
                "h-4 w-4 text-text-secondary transition-transform",
                isOpen && "rotate-180",
              )}
              aria-hidden="true"
            />
          </button>
          {onDeleteEvent || onArchiveEvent || onRestoreEvent ? (
            <RowActions label={`Actions for ${event.name}`}>
              <ArchiveMenuItems
                archived={isArchivedRecord(event)}
                onArchive={onArchiveEvent ? () => onArchiveEvent(event) : undefined}
                onRestore={onRestoreEvent ? () => onRestoreEvent(event) : undefined}
                label="event"
              />
              {onDeleteEvent ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => onDeleteEvent(event)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete event
                  </DropdownMenuItem>
                </>
              ) : null}
            </RowActions>
          ) : null}
        </div>
      </div>

      <EventCardContents open={isOpen}>
        <div className="border-t border-hairline">
          {tournaments.length === 0 ? (
            <p className="px-5 py-3 pl-12 type-caption-1 text-text-muted">{emptyLabel}</p>
          ) : (
            tournaments.map((t) => (
              <div
                key={t.id}
                className="flex w-full items-center gap-2 border-b border-hairline pr-3 last:border-b-0 hover:bg-surface-1"
              >
                <button
                  type="button"
                  onClick={() => onOpenTournament(t.slug)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 px-5 py-3 pl-12 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="min-w-0">
                    <p className="flex min-w-0 items-center gap-2 type-subheadline font-medium">
                      <span className="truncate">{t.name.toUpperCase()}</span>
                      {showTournamentBadge(t) ? <OrbiterBadge assignment={t.assignment} /> : null}
                    </p>
                    <p className="mt-0.5 type-caption-1 text-text-secondary">
                      {t.num_rounds} rounds &middot; {t.player_count ?? 0} players
                      {t.assignment && t.assignment.permissions.length > 0
                        ? ` \u00b7 ${permissionSummary(t.assignment.permissions)}`
                        : null}
                    </p>
                  </div>
                  <TournamentStatusBadge tournament={t} />
                </button>
              </div>
            ))
          )}
        </div>
      </EventCardContents>
    </div>
  );
}

export function StandaloneRow({
  tournament,
  hasOrbiterGrant = false,
  onOpen,
  onDelete,
  onArchive,
  onRestore,
  starred = false,
  onToggleStar,
}: {
  tournament: Tournament;
  /** Presentation only; resolved from the workspace's live Arbiter grants. */
  hasOrbiterGrant?: boolean;
  onOpen: (slug: string) => void;
  onDelete?: (tournament: Tournament) => void;
  onArchive?: (tournament: Tournament) => void;
  onRestore?: (tournament: Tournament) => void;
  /** Star pins this tournament to the top of the list. */
  starred?: boolean;
  onToggleStar?: () => void;
}) {
  return (
    <div className="mb-3 flex w-full items-center gap-2 rounded-xl border border-hairline bg-surface-0 pr-3 hover:bg-surface-1">
      <button
        type="button"
        onClick={() => onOpen(tournament.slug)}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-5 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-center gap-3">
          <Trophy className="h-[18px] w-[18px] shrink-0 text-text-secondary" aria-hidden="true" />
          <div className="min-w-0">
            <p className="flex min-w-0 items-center gap-2 text-[15px] font-medium tracking-wide">
              <span className="truncate">{tournament.name.toUpperCase()}</span>
              {tournament.assignment || hasOrbiterGrant ? (
                <OrbiterBadge assignment={tournament.assignment} />
              ) : null}
            </p>
            <p className="mt-0.5 truncate type-caption-1 text-text-secondary">
              {tournament.assignment
                ? `${assignmentMeta(tournament.assignment)} \u00b7 ${standaloneMeta(tournament)}`
                : standaloneMeta(tournament)}
            </p>
          </div>
        </div>
      </button>
      <div className="flex shrink-0 items-center gap-3">
        {onToggleStar ? (
          <StarToggle starred={starred} onToggle={onToggleStar} name={tournament.name} />
        ) : null}
        <TournamentStatusBadge tournament={tournament} />
        {onDelete || onArchive || onRestore ? (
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
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete tournament
                </DropdownMenuItem>
              </>
            ) : null}
          </RowActions>
        ) : null}
      </div>
    </div>
  );
}
