// Clubs — mobile presentation.
//
// Renders the real clubs returned by listClubs. Search text and the open action
// sheet are presentation state only; create / edit / duplicate / delete stay in
// the existing dialogs and mutations owned by the route.

import { Link } from "@tanstack/react-router";
import { MoreVertical, Plus } from "lucide-react";

import { FilterSearchInput } from "@/components/common/filter-toolbar";
import { Button } from "@/components/ui/button";
import { MobileClubsSkeleton } from "@/components/clubs/ClubsSkeleton";
import {
  MobileCard,
  MobileEmpty,
  MobileLargeTitle,
  MobilePage,
} from "@/components/mobile/mobile-ui";
import type { ClubSummary } from "@/services/club/clubs.types";
import { ClubAvatar } from "@/components/clubs/ClubAvatar";

export interface MobileClubsListProps {
  clubs: readonly ClubSummary[];
  loading: boolean;
  search: string;
  onSearchChange: (next: string) => void;
  onNew: () => void;
  onOpenActions: (club: ClubSummary) => void;
}

export function MobileClubsList({
  clubs,
  loading,
  search,
  onSearchChange,
  onNew,
  onOpenActions,
}: MobileClubsListProps) {
  return (
    <MobilePage className="space-y-3">
      <MobileLargeTitle
        title="Clubs"
        subtitle="Reusable groups of players. A player can belong to many clubs."
        action={
          <Button
            type="button"
            size="icon"
            aria-label="New club"
            className="size-9 rounded-full"
            onClick={onNew}
          >
            <Plus className="size-5" aria-hidden />
          </Button>
        }
      />

      <FilterSearchInput
        id="mobile-clubs-search"
        value={search}
        onChange={onSearchChange}
        placeholder="Search clubs"
      />

      {loading ? (
        <MobileClubsSkeleton />
      ) : clubs.length === 0 ? (
        <MobileEmpty
          title={search.trim() === "" ? "No clubs yet" : "No clubs match that search"}
          description={
            search.trim() === ""
              ? "Group players once, then reuse the club every time you create a tournament."
              : "Try a different name."
          }
          action={
            search.trim() === "" ? (
              <Button type="button" onClick={onNew}>
                <Plus className="mr-1.5 size-4" aria-hidden />
                New club
              </Button>
            ) : null
          }
        />
      ) : (
        <ul className="min-w-0 space-y-2.5">
          {clubs.map((club) => (
            <li key={club.id} className="min-w-0">
              <MobileCard className="relative min-w-0">
                <Link
                  to="/clubs/$id"
                  params={{ id: club.id }}
                  className="block min-w-0 px-4 py-3.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5 pr-9">
                    <ClubAvatar clubId={club.id} name={club.name} size={32} />
                    <p className="min-w-0 text-[0.96875rem] leading-snug font-bold break-words">
                      {club.name}
                    </p>
                  </div>
                  <p className="mt-0.5 pr-9 text-[0.78125rem] leading-snug break-words text-text-secondary">
                    {club.description?.trim() ? club.description : "—"}
                  </p>
                  <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
                    <span className="rounded-full bg-control px-2.5 py-0.5 text-[0.75rem] font-bold text-text-secondary">
                      {club.player_count} player{club.player_count === 1 ? "" : "s"}
                    </span>
                    <span className="truncate text-right text-[0.75rem] text-text-muted">
                      Created {new Date(club.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </Link>
                <button
                  type="button"
                  aria-label={`Actions for ${club.name}`}
                  onClick={(event) => {
                    // Never let the action button bubble into the card link.
                    event.preventDefault();
                    event.stopPropagation();
                    onOpenActions(club);
                  }}
                  className="absolute top-2 right-1.5 grid size-10 place-items-center rounded-full text-text-muted transition-colors active:bg-accent"
                >
                  <MoreVertical className="size-5" aria-hidden />
                </button>
              </MobileCard>
            </li>
          ))}
        </ul>
      )}
    </MobilePage>
  );
}
