// Presentation layer for the organization Players roster.
//
// Responsive representation follows the approved Check-in model — horizontal
// scrolling is never the primary answer:
//   <640px   → player cards
//   640px+   → reduced table: Player / Rating / Tournaments / Actions
//   1024px+  → full table, adding Registration ID and Club / Federation
//
// All data arrives from the existing queries; no business logic lives here.

import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";

import { PanelEmpty, PanelTableSkeleton } from "@/components/common/PanelStates";
import { StatusBadge } from "@/components/common/StatusBadge";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  EMPTY_PARTICIPATION,
  formatParticipation,
  type ParticipationSummary,
} from "@/lib/registration/participation";
import type { Player } from "@/services/player/players.functions";

export interface PlayersTableProps {
  players: readonly Player[];
  participation: ReadonlyMap<string, ParticipationSummary>;
  participationLoading: boolean;
  loading: boolean;
  duplicateIds: ReadonlySet<string>;
  onAddPlayer: () => void;
  /** Opens the participation history surface for a player. */
  onShowParticipation: (player: Player) => void;
  renderActions: (player: Player) => ReactNode;
  /** True when the roster has players but the current search/filters hide them all. */
  filteredEmpty?: boolean;
  /** The existing filter/search reset handler. */
  onClearFilters?: () => void;
}

function DuplicateFlag({ name }: { name: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={`Possible duplicate player: ${name}`}
          className="text-warning inline-flex"
        >
          <AlertTriangle className="size-3.5" aria-hidden="true" />
        </span>
      </TooltipTrigger>
      <TooltipContent>Possible duplicate</TooltipContent>
    </Tooltip>
  );
}

function ArchivedBadge() {
  return <StatusBadge domain="player" status="archived" className="shrink-0" />;
}

function ratingLabel(rating: number): string {
  return rating > 0 ? String(rating) : "—";
}

function clubLabel(player: Player): string {
  return player.club_name ?? player.federation ?? "Not set";
}

function clubIsSet(player: Player): boolean {
  return Boolean(player.club_name ?? player.federation);
}

/** Name is the primary identifier; long names truncate but stay readable. */
function PlayerName({ player, duplicate }: { player: Player; duplicate: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="truncate font-medium" title={player.name}>
        {player.name}
      </span>
      {duplicate ? <DuplicateFlag name={player.name} /> : null}
      {player.archived_at ? <ArchivedBadge /> : null}
    </div>
  );
}

export function PlayersTable({
  players,
  participation,
  participationLoading,
  loading,
  duplicateIds,
  onAddPlayer,
  onShowParticipation,
  renderActions,
  filteredEmpty = false,
  onClearFilters,
}: PlayersTableProps) {
  const summaryFor = (id: string) => participation.get(id) ?? EMPTY_PARTICIPATION;

  const registrationLabel = (id: string) => {
    if (participationLoading && !participation.has(id)) return null;
    return summaryFor(id).primaryNumber ?? "—";
  };

  const tournamentsResolved = (id: string) => !(participationLoading && !participation.has(id));

  if (loading) {
    return (
      <>
        <div className="hidden lg:block">
          <PanelTableSkeleton rows={6} columns={6} label="Loading players" />
        </div>
        <div className="hidden sm:block lg:hidden">
          <PanelTableSkeleton rows={6} columns={4} label="Loading players" />
        </div>
        <div className="sm:hidden">
          <PanelTableSkeleton rows={4} columns={2} label="Loading players" />
        </div>
      </>
    );
  }

  if (players.length === 0) {
    return filteredEmpty ? (
      <PanelEmpty
        title="No players match the current search and filters"
        description="Adjust the search text, or reset the filters to see the full roster."
        {...(onClearFilters
          ? {
              action: (
                <Button variant="outline" size="sm" onClick={onClearFilters}>
                  Clear search and filters
                </Button>
              ),
            }
          : {})}
      />
    ) : (
      <PanelEmpty
        title="No players yet"
        description="Players registered for your events will appear here."
        action={<Button onClick={onAddPlayer}>Add player</Button>}
      />
    );
  }

  const participationCell = (player: Player) => {
    if (!tournamentsResolved(player.id)) return <span className="text-muted-foreground">…</span>;
    const summary = summaryFor(player.id);
    if (summary.total === 0) return <span className="text-muted-foreground">No registrations</span>;
    return (
      <Button
        variant="link"
        className="text-muted-foreground h-auto p-0 type-subheadline font-normal"
        onClick={() => onShowParticipation(player)}
      >
        {formatParticipation(summary)}
      </Button>
    );
  };

  return (
    <TooltipProvider delayDuration={200}>
      {/* Tablet / desktop. Registration ID and Club appear from `lg`. */}
      <div className="border-border bg-card hidden overflow-hidden rounded-xl border sm:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col" className="h-11">
                Name
              </TableHead>
              <TableHead scope="col" className="h-11 w-24 text-right">
                Rating
              </TableHead>
              <TableHead scope="col" className="hidden h-11 w-36 lg:table-cell">
                Registration ID
              </TableHead>
              <TableHead scope="col" className="h-11 w-40">
                Tournaments
              </TableHead>
              <TableHead scope="col" className="hidden h-11 lg:table-cell">
                Club / Federation
              </TableHead>
              <TableHead scope="col" className="h-11 w-16 text-right">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {players.map((player) => (
              <TableRow
                key={player.id}
                tabIndex={0}
                className="focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-inset"
              >
                <TableCell className="py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <PlayerAvatar
                      name={player.name}
                      playerId={player.id}
                      avatarSlug={player.avatar_slug}
                    />
                    <div className="min-w-0">
                      <PlayerName player={player} duplicate={duplicateIds.has(player.id)} />
                      <p className="text-muted-foreground truncate type-caption-1 lg:hidden">
                        <span className="font-mono tabular-nums">
                          {registrationLabel(player.id) ?? "…"}
                        </span>
                        {" · "}
                        {clubLabel(player)}
                      </p>
                      {player.player_type ? (
                        <p className="text-muted-foreground hidden type-caption-1 uppercase lg:block">
                          {player.player_type}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground text-right tabular-nums">
                  {ratingLabel(player.rating)}
                </TableCell>
                <TableCell className="text-muted-foreground hidden font-mono type-caption-1 tabular-nums lg:table-cell">
                  {registrationLabel(player.id) ?? "…"}
                </TableCell>
                <TableCell className="type-subheadline">{participationCell(player)}</TableCell>
                <TableCell
                  className={
                    clubIsSet(player)
                      ? "hidden type-subheadline lg:table-cell"
                      : "text-muted-foreground hidden type-subheadline lg:table-cell"
                  }
                >
                  {clubLabel(player)}
                </TableCell>
                <TableCell className="text-right">{renderActions(player)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Mobile: cards carrying the same information and the same actions. */}
      <ul className="space-y-2 sm:hidden">
        {players.map((player) => (
          <li key={player.id} className="border-border bg-card rounded-xl border p-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <PlayerAvatar
                  name={player.name}
                  playerId={player.id}
                  avatarSlug={player.avatar_slug}
                />
                <div className="min-w-0 space-y-1">
                  <PlayerName player={player} duplicate={duplicateIds.has(player.id)} />
                  <p className="text-muted-foreground truncate font-mono type-caption-1 tabular-nums">
                    {registrationLabel(player.id) ?? "…"}
                  </p>
                  <p className="text-muted-foreground type-caption-1">
                    Rating <span className="tabular-nums">{ratingLabel(player.rating)}</span> ·{" "}
                    {clubLabel(player)}
                  </p>
                  <div className="type-caption-1">{participationCell(player)}</div>
                </div>
              </div>
              <div className="shrink-0">{renderActions(player)}</div>
            </div>
          </li>
        ))}
      </ul>
    </TooltipProvider>
  );
}
