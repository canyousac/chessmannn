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
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  EventAppearanceMenu,
  EventListArtwork,
  cardStyle,
  eventListStyle,
  useEventListAppearance,
  useTournamentListAppearance,
  type TournamentListAppearance,
} from "./EventListAppearance";
import { CornerArtPicker } from "@/components/events/CornerArtPicker";
import { ThemeSwatches } from "@/components/events/EventTournamentsPanel";
import { EventCardContents } from "@/components/tournaments/EventCardContents";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  Folder,
  Image,
  MoreVertical,
  Star,
  Trash2,
  Trophy,
} from "lucide-react";
import { cn } from "@/lib/utils";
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

/** Warms a detail route (code + loader) on hover/press/focus, so the first
 * click lands on the real page and the card morph never captures a skeleton. */
function usePreloadIntent(
  target:
    | { to: "/events/$id"; params: { id: string } }
    | { to: "/tournaments/$slug"; params: { slug: string } },
) {
  const router = useRouter();
  const preload = () => {
    void router.preloadRoute(target as never).catch(() => undefined);
  };
  return { onPointerEnter: preload, onPointerDown: preload, onFocus: preload };
}

export const EVENT_STATUS_LABELS: Record<string, string> = {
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
    <Button
      variant="ghost"
      type="button"
      aria-pressed={starred}
      aria-label={starred ? `Unstar ${name}` : `Star ${name}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={cn(
        "tp-eb tp-star focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        starred && "on",
      )}
    >
      <Star className={cn("h-5 w-5", starred && "fill-current")} aria-hidden="true" />
    </Button>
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

export function EventGroup({
  event,
  hasOrbiterGrant = false,
  orbiterTournamentIds = [],
  tournaments,
  onOpenEvent,
  onOpenTournament,
  onDeleteEvent,
  onArchiveEvent,
  onRestoreEvent,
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
  onArchiveEvent?: (event: EventSummary) => void;
  onRestoreEvent?: (event: EventSummary) => void;
  /** Shown when the group has no visible tournaments (e.g. while searching). */
  emptyLabel?: string;
  /** Star pins this event to the top of the list. */
  starred?: boolean;
  onToggleStar?: () => void;
  /** Presentation only: every group folds shut while a drag is active so rows
   * line up at one short height; the expanded state itself is kept. */
  forceCollapsed?: boolean;
}) {
  const appearance = useEventListAppearance(event.id);
  const preloadEvent = usePreloadIntent({ to: "/events/$id", params: { id: event.id } });
  const router = useRouter();
  const preloadSection = (slug: string) => () => {
    void router
      .preloadRoute({ to: "/tournaments/$slug", params: { slug } } as never)
      .catch(() => undefined);
  };
  const [expanded, setExpanded] = useState(true);
  const isOpen = expanded && !forceCollapsed;
  const day = formatDay(event.start_date);
  // One badge per granted scope: when the event header carries it, the nested
  // rows reached through that same grant stay plain.
  const eventShowsBadge = Boolean(event.assignment || hasOrbiterGrant);
  const showTournamentBadge = (t: Tournament) =>
    !eventShowsBadge && (Boolean(t.assignment) || orbiterTournamentIds.includes(t.id));

  return (
    <article className={`tp tp-ec ${isOpen ? "open" : ""}`} style={eventListStyle(appearance)}>
      <header className="tp-eh">
        <EventListArtwork appearance={appearance} />
        <span className="tp-efold">
          <Folder aria-hidden="true" />
        </span>
        <Button
          variant="ghost"
          type="button"
          {...preloadEvent}
          onClick={() => onOpenEvent(event.id)}
          className="tp-eopen"
        >
          <div className="tp-etx">
            <p className="tp-en flex min-w-0 items-center gap-2">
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
        </Button>
        <div className="tp-ectl">
          {onToggleStar ? (
            <StarToggle starred={starred} onToggle={onToggleStar} name={event.name} />
          ) : null}
          <span className="tp-pill tp-ep">{EVENT_STATUS_LABELS[event.status] ?? event.status}</span>
          <Button
            variant="ghost"
            type="button"
            aria-label={isOpen ? `Collapse ${event.name}` : `Expand ${event.name}`}
            aria-expanded={isOpen}
            onClick={() => setExpanded((v) => !v)}
            className="tp-eb tp-evt"
          >
            <ChevronDown
              className={cn(
                "h-4 w-4 text-text-secondary transition-transform",
                isOpen && "rotate-180",
              )}
              aria-hidden="true"
            />
          </Button>
          {onDeleteEvent || onArchiveEvent || onRestoreEvent ? (
            <EventAppearanceMenu id={event.id} name={event.name} appearance={appearance}>
              {isArchivedRecord(event) ? (
                onRestoreEvent ? (
                  <Button
                    variant="ghost"
                    role="menuitem"
                    className="tp-item"
                    onClick={() => onRestoreEvent(event)}
                  >
                    <ArchiveRestore />
                    Restore event
                  </Button>
                ) : null
              ) : onArchiveEvent ? (
                <Button
                  variant="ghost"
                  role="menuitem"
                  className="tp-item"
                  onClick={() => onArchiveEvent(event)}
                >
                  <Archive />
                  Archive event
                </Button>
              ) : null}
              {onDeleteEvent ? (
                <Button
                  variant="ghost"
                  role="menuitem"
                  className="tp-item tp-danger"
                  onClick={() => onDeleteEvent(event)}
                >
                  <Trash2 />
                  Delete event
                </Button>
              ) : null}
            </EventAppearanceMenu>
          ) : null}
        </div>
      </header>

      <EventCardContents open={isOpen}>
        <div className="border-t border-hairline">
          {tournaments.length === 0 ? (
            <p className="px-5 py-3 pl-12 type-caption-1 text-text-muted">{emptyLabel}</p>
          ) : (
            tournaments.map((t) => (
              <div key={t.id} className="tp-row">
                <Button
                  variant="ghost"
                  type="button"
                  onPointerEnter={preloadSection(t.slug)}
                  onPointerDown={preloadSection(t.slug)}
                  onClick={() => onOpenTournament(t.slug)}
                  className="tp-ropen"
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
                  <TournamentStatusBadge tournament={t} className="rounded-full px-3.5 py-1.5" />
                </Button>
              </div>
            ))
          )}
        </div>
      </EventCardContents>
    </article>
  );
}

/** Menu row inside a .tp-pop (click-toggled, not Radix), like the card menus. */
function MenuButton({
  children,
  danger = false,
  onClick,
}: {
  children: ReactNode;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      type="button"
      role="menuitem"
      className={cn("tp-item", danger && "tp-danger")}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/** Standalone tournament card menu: theme colour, artwork colour and corner
 * artwork (device-local, tournament key space) plus the lifecycle actions the
 * page passes in. Appearance choices never touch server data. */
function TournamentAppearanceMenu({
  id,
  name,
  appearance,
  children,
}: {
  id: string;
  name: string;
  appearance: TournamentListAppearance;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [picker, setPicker] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="tp-menu" ref={ref}>
      <Button
        variant="ghost"
        type="button"
        className="tp-eb"
        aria-label={`Tournament options for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreVertical aria-hidden="true" />
      </Button>
      {open ? (
        <div className="tp-pop" role="menu">
          <ThemeSwatches
            current={appearance.theme.color}
            original={appearance.theme.defaultColor}
            onPick={(color) =>
              appearance.changeColor(id, color === appearance.theme.defaultColor ? null : color)
            }
          />
          <ThemeSwatches
            label="Artwork color"
            current={appearance.artColor}
            original={appearance.theme.art.base}
            onPick={(color) => appearance.setArtColor(id, color)}
          />
          <Button
            variant="ghost"
            data-art-control=""
            role="menuitem"
            className="tp-item"
            onClick={() => {
              setOpen(false);
              setPicker(true);
            }}
          >
            <Image aria-hidden="true" />
            Corner artwork
          </Button>
          {children ? (
            <>
              <div className="tp-sep" />
              {children}
            </>
          ) : null}
        </div>
      ) : null}
      {picker ? (
        <CornerArtPicker
          open={picker}
          onOpenChange={setPicker}
          selected={appearance.theme.art.id}
          onPick={(art) => appearance.setArt(id, art)}
        />
      ) : null}
    </div>
  );
}

/** Standalone tournament card — the supplied tp-sc card, matching event cards. */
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
  const appearance = useTournamentListAppearance(tournament.id);
  const preloadTournament = usePreloadIntent({
    to: "/tournaments/$slug",
    params: { slug: tournament.slug },
  });
  return (
    <article className="tp tp-ec tp-sc" style={cardStyle(appearance)}>
      <header className="tp-eh">
        <EventListArtwork appearance={appearance} height={56} />
        <span className="tp-efold">
          <Trophy aria-hidden="true" />
        </span>
        <Button
          variant="ghost"
          type="button"
          {...preloadTournament}
          onClick={() => onOpen(tournament.slug)}
          className="tp-eopen"
        >
          <div className="tp-etx">
            <p className="tp-en flex min-w-0 items-center gap-2">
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
        </Button>
        <div className="tp-ectl">
          {onToggleStar ? (
            <StarToggle starred={starred} onToggle={onToggleStar} name={tournament.name} />
          ) : null}
          <TournamentStatusBadge tournament={tournament} className="rounded-full px-3.5 py-1.5" />
          <TournamentAppearanceMenu
            id={tournament.id}
            name={tournament.name}
            appearance={appearance}
          >
            {isArchivedRecord(tournament) ? (
              onRestore ? (
                <MenuButton onClick={() => onRestore(tournament)}>
                  <ArchiveRestore />
                  Restore tournament
                </MenuButton>
              ) : null
            ) : onArchive ? (
              <MenuButton onClick={() => onArchive(tournament)}>
                <Archive />
                Archive tournament
              </MenuButton>
            ) : null}
            {onDelete ? (
              <MenuButton danger onClick={() => onDelete(tournament)}>
                <Trash2 />
                Delete tournament
              </MenuButton>
            ) : null}
          </TournamentAppearanceMenu>
        </div>
      </header>
    </article>
  );
}
