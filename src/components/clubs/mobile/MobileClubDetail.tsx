// Club detail — mobile presentation.
//
// Every row comes from listClubMembers and every action is a callback into the
// route's existing mutations and dialogs (add player, import, add existing,
// remove selected, create tournament).

import { Link } from "@tanstack/react-router";
import { CalendarPlus, ChevronDown, ChevronLeft, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FilterSearchInput } from "@/components/common/filter-toolbar";
import { Skeleton } from "@/components/ui/skeleton";
import { MobilePage } from "@/components/mobile/mobile-ui";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import type { PlayerSummary } from "@/services/club/clubs.types";
import { ClubAvatar } from "@/components/clubs/ClubAvatar";

export interface MobileClubDetailProps {
  clubId?: string;
  clubName: string;
  clubDescription: string | null;
  memberCount: number;
  players: readonly PlayerSummary[];
  loading: boolean;
  search: string;
  onSearchChange: (next: string) => void;
  selected: Set<string>;
  onToggle: (playerId: string) => void;
  onRemoveSelected: () => void;
  removing: boolean;
  onAddPlayer: () => void;
  onOpenAddOptions: () => void;
  onCreateTournament: () => void;
}

export function MobileClubDetail({
  clubId,
  clubName,
  clubDescription,
  memberCount,
  players,
  loading,
  search,
  onSearchChange,
  selected,
  onToggle,
  onRemoveSelected,
  removing,
  onAddPlayer,
  onOpenAddOptions,
  onCreateTournament,
}: MobileClubDetailProps) {
  return (
    <MobilePage className="space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <Link
          to="/clubs"
          className="inline-flex min-h-9 min-w-0 items-center gap-0.5 text-[0.9375rem] font-semibold text-primary"
        >
          <ChevronLeft className="size-5 shrink-0" aria-hidden />
          <span className="truncate">Clubs</span>
        </Link>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 shrink-0 gap-1.5 rounded-full px-3.5 text-[0.8125rem]"
          onClick={onCreateTournament}
        >
          <CalendarPlus className="size-4" aria-hidden />
          Create tournament
        </Button>
      </div>

      <header className="min-w-0 px-1">
        <div className="flex min-w-0 items-center gap-3">
          {clubId ? <ClubAvatar clubId={clubId} name={clubName} size={40} /> : null}
          <h1 className="min-w-0 text-[1.5rem] leading-tight font-bold tracking-[-0.02em] break-words">
            {clubName}
          </h1>
        </div>
        {clubDescription?.trim() ? (
          <p className="mt-1 text-[0.8125rem] leading-snug break-words text-text-secondary">
            {clubDescription}
          </p>
        ) : null}
        <p className="mt-0.5 text-[0.8125rem] text-text-muted">
          {memberCount} player{memberCount === 1 ? "" : "s"}
        </p>
      </header>

      <div className="flex min-w-0">
        <Button
          type="button"
          className="min-h-11 min-w-0 flex-1 gap-1.5 rounded-l-full rounded-r-none text-[0.875rem] font-bold"
          onClick={onAddPlayer}
        >
          <Plus className="size-4 shrink-0" aria-hidden />
          Add player
        </Button>
        <Button
          type="button"
          aria-label="More player options"
          className="min-h-11 shrink-0 rounded-l-none rounded-r-full border-l border-primary-foreground/25 px-4"
          onClick={onOpenAddOptions}
        >
          <ChevronDown className="size-4" aria-hidden />
        </Button>
      </div>

      <FilterSearchInput
        id="mobile-club-players-search"
        value={search}
        onChange={onSearchChange}
        placeholder="Search players in this club"
      />

      <div className="min-w-0">
        <button
          type="button"
          disabled={selected.size === 0 || removing}
          onClick={onRemoveSelected}
          className="min-h-10 rounded-full bg-destructive/10 px-3.5 text-[0.78125rem] font-bold text-destructive transition-opacity disabled:opacity-50"
        >
          Remove selected ({selected.size})
        </button>
      </div>

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-14 rounded-card" />
          <Skeleton className="h-14 rounded-card" />
        </div>
      ) : players.length === 0 ? (
        <p className="rounded-card border border-hairline bg-surface-0 px-4 py-8 text-center text-[0.875rem] text-text-secondary">
          {search.trim() === "" ? "No players in this club yet." : "No matching players."}
        </p>
      ) : (
        <ul className="min-w-0 space-y-2" aria-label="Players">
          {players.map((player) => (
            <li
              key={player.id}
              className="border-hairline bg-surface-1 flex min-w-0 items-center gap-3 rounded-xl border p-3"
            >
              <Checkbox
                aria-label={`Select ${player.name}`}
                className="size-5 shrink-0"
                checked={selected.has(player.id)}
                onCheckedChange={() => onToggle(player.id)}
              />
              <PlayerAvatar
                name={player.name}
                playerId={player.id}
                avatarSlug={player.avatar_slug ?? null}
                className="size-9"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate type-subheadline font-medium" title={player.name}>
                  {player.name}
                </p>
                <p className="text-muted-foreground mt-1 truncate type-caption-1">
                  Rating {player.rating > 0 ? player.rating : "—"} · Federation{" "}
                  {player.federation ?? "—"}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </MobilePage>
  );
}
