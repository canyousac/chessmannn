/**
 * Player-selection section shown inside the existing create-tournament dialog
 * when the organizer starts from a Club. The Club is only the source of the
 * initial selection: nothing here mutates club membership or player profiles.
 */
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FilterSearchInput, FilterToolbar } from "@/components/common/filter-toolbar";
import {
  clearVisible,
  filterPlayers,
  selectAllVisible,
  toggleSelection,
} from "@/services/club/enrollment-sources";
import type { PlayerSummary } from "@/services/club/clubs.types";

interface Props {
  clubName: string;
  members: readonly PlayerSummary[];
  loading?: boolean;
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
}

export function ClubTournamentPlayers({
  clubName,
  members,
  loading = false,
  selected,
  onSelectedChange,
}: Props) {
  const [term, setTerm] = useState("");
  const visible = useMemo(
    () => filterPlayers(members, { search: term || undefined }),
    [members, term],
  );
  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));

  return (
    <section className="space-y-3 rounded-lg border border-border p-3 sm:col-span-2">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <div>
          <h3 className="type-subheadline font-medium">Players</h3>
          <p className="type-caption-1 text-muted-foreground">Using club: {clubName}</p>
        </div>
        <p className="type-caption-1 text-muted-foreground" data-testid="club-selected-count">
          {selected.size === 0 ? "No players selected" : `${selected.size} players selected`}
        </p>
      </div>

      {members.length > 0 ? (
        <FilterToolbar label="Club player filters">
          <FilterSearchInput
            id="club-tournament-players-search"
            placeholder="Search players in this club"
            value={term}
            onChange={setTerm}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onSelectedChange(
                allVisibleSelected
                  ? clearVisible(selected, visible)
                  : selectAllVisible(selected, visible),
              )
            }
          >
            {allVisibleSelected ? "Deselect visible" : "Select all visible"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onSelectedChange(new Set())}
          >
            Clear selection
          </Button>
        </FilterToolbar>
      ) : null}

      <div className="max-h-56 overflow-auto rounded border border-border">
        {loading ? (
          <p className="p-3 text-center type-subheadline text-muted-foreground">Loading…</p>
        ) : members.length === 0 ? (
          <p className="p-3 text-center type-subheadline text-muted-foreground">
            This club has no players yet. You can still create the tournament and add players later.
          </p>
        ) : visible.length === 0 ? (
          <p className="p-3 text-center type-subheadline text-muted-foreground">
            No matching players.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                <Checkbox
                  id={`club-player-${p.id}`}
                  checked={selected.has(p.id)}
                  onCheckedChange={() => onSelectedChange(toggleSelection(selected, p.id))}
                />
                <label
                  htmlFor={`club-player-${p.id}`}
                  className="flex-1 cursor-pointer type-subheadline"
                >
                  <span className="font-medium">{p.name}</span>
                  <span className="ml-2 type-caption-1 text-muted-foreground">
                    Rating {p.rating}
                    {p.federation ? ` · ${p.federation}` : ""}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
