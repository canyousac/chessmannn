import { ClubAvatar } from "@/components/clubs/ClubAvatar";
import {
  FilterPopoverButton,
  FilterResetButton,
  FilterSearchInput,
  FilterToolbar,
} from "@/components/common/filter-toolbar";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { listClubOptions } from "@/services/club/clubs.functions";
import { searchPlayersPage } from "@/services/club/enrollmentSources.functions";
import {
  clearVisible,
  selectAllVisible,
  toggleSelection,
} from "@/services/club/enrollment-sources";
import type { EnrollmentFilterMode, PlayerSummary } from "@/services/club/clubs.types";
import type { PlayerType } from "@/integrations/supabase/types";

const PAGE_SIZE = 50;
const ANY = "__any__";

export interface PlayerPickerProps {
  /** Restrict candidates to the members of this club. */
  sourceClubId?: string | null;
  /** Restrict candidates to the roster of this (previous) tournament. */
  sourceTournamentId?: string | null;
  /** Target tournament, enables the enrolled / not enrolled filter. */
  tournamentId?: string | null;
  /** Ids already on the target roster (or already in the list) — shown as a badge. */
  existingIds?: ReadonlySet<string>;
  existingLabel?: string;
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  /** Preselect every loaded row when the source changes (list / tournament import). */
  autoSelectPage?: boolean;
  defaultEnrollmentMode?: EnrollmentFilterMode;
}

export function PlayerPicker({
  sourceClubId = null,
  sourceTournamentId = null,
  tournamentId = null,
  existingIds = new Set<string>(),
  existingLabel = "Enrolled",
  selected,
  onSelectedChange,
  autoSelectPage = false,
  defaultEnrollmentMode = "all",
}: PlayerPickerProps) {
  const search = useServerFn(searchPlayersPage);
  const clubsFn = useServerFn(listClubOptions);

  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [clubId, setClubId] = useState<string>(ANY);
  const [federation, setFederation] = useState("");
  const [ratingMin, setRatingMin] = useState("");
  const [ratingMax, setRatingMax] = useState("");
  const [playerType, setPlayerType] = useState<string>(ANY);
  const [enrollment, setEnrollment] = useState<EnrollmentFilterMode>(defaultEnrollmentMode);
  const [page, setPage] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(term), 250);
    return () => clearTimeout(t);
  }, [term]);

  useEffect(() => {
    setPage(0);
  }, [
    debounced,
    clubId,
    federation,
    ratingMin,
    ratingMax,
    playerType,
    enrollment,
    sourceClubId,
    sourceTournamentId,
  ]);

  const clubsQuery = useQuery({ queryKey: ["clubs"], queryFn: () => clubsFn({ data: undefined }) });

  const params = useMemo(
    () => ({
      search: debounced || undefined,
      clubId: clubId === ANY ? null : clubId,
      federation: federation.trim() || null,
      ratingMin: ratingMin === "" ? null : Number(ratingMin),
      ratingMax: ratingMax === "" ? null : Number(ratingMax),
      playerType: playerType === ANY ? null : (playerType as PlayerType),
      sourceClubId,
      sourceTournamentId,
      tournamentId,
      enrollment,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    }),
    [
      debounced,
      clubId,
      federation,
      ratingMin,
      ratingMax,
      playerType,
      sourceClubId,
      sourceTournamentId,
      tournamentId,
      enrollment,
      page,
    ],
  );

  const { data, isFetching, error } = useQuery({
    queryKey: ["player-search", params],
    queryFn: () => search({ data: params }),
    placeholderData: (prev) => prev,
  });

  const rows: PlayerSummary[] = data?.rows ?? [];
  const total = data?.total ?? 0;

  useEffect(() => {
    if (!autoSelectPage || rows.length === 0) return;
    onSelectedChange(selectAllVisible(selected, rows));
    // Preselect only when a freshly loaded page arrives for an import source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSelectPage, data]);

  const allVisibleSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  return (
    <div className="space-y-3">
      <FilterToolbar label="Player search">
        <FilterSearchInput
          id="player-picker-search"
          placeholder="Search by name"
          value={term}
          onChange={setTerm}
        />
        <FilterPopoverButton
          label="Filter players"
          activeCount={
            (clubId !== ANY ? 1 : 0) +
            (federation.trim() !== "" ? 1 : 0) +
            (playerType !== ANY ? 1 : 0) +
            (ratingMin !== "" ? 1 : 0) +
            (ratingMax !== "" ? 1 : 0) +
            (tournamentId && enrollment !== "all" ? 1 : 0)
          }
        >
          <Select value={clubId} onValueChange={setClubId}>
            <SelectTrigger>
              <SelectValue placeholder="Club" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any club</SelectItem>
              {(clubsQuery.data ?? []).map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  <span className="flex min-w-0 items-center gap-2">
                    <ClubAvatar clubId={c.id} name={c.name} size={24} />
                    <span className="truncate">{c.name}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            placeholder="Federation"
            value={federation}
            onChange={(e) => setFederation(e.target.value)}
          />
          <Select value={playerType} onValueChange={setPlayerType}>
            <SelectTrigger>
              <SelectValue placeholder="Player type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any type</SelectItem>
              <SelectItem value="generic">Generic</SelectItem>
              <SelectItem value="fide">FIDE</SelectItem>
              <SelectItem value="cfc">CFC</SelectItem>
            </SelectContent>
          </Select>
          <Input
            type="number"
            placeholder="Min rating"
            value={ratingMin}
            onChange={(e) => setRatingMin(e.target.value)}
          />
          <Input
            type="number"
            placeholder="Max rating"
            value={ratingMax}
            onChange={(e) => setRatingMax(e.target.value)}
          />
          {tournamentId ? (
            <Select
              value={enrollment}
              onValueChange={(v) => setEnrollment(v as EnrollmentFilterMode)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All players</SelectItem>
                <SelectItem value="not_enrolled">Not enrolled</SelectItem>
                <SelectItem value="enrolled">Already enrolled</SelectItem>
              </SelectContent>
            </Select>
          ) : null}
          <FilterResetButton
            onClick={() => {
              setClubId(ANY);
              setFederation("");
              setPlayerType(ANY);
              setRatingMin("");
              setRatingMax("");
            }}
          />
        </FilterPopoverButton>
      </FilterToolbar>

      <div className="flex flex-wrap items-center justify-between gap-2 type-caption-1 text-muted-foreground">
        <div className="flex gap-3">
          <button
            type="button"
            className="underline"
            onClick={() =>
              onSelectedChange(
                allVisibleSelected
                  ? clearVisible(selected, rows)
                  : selectAllVisible(selected, rows),
              )
            }
          >
            {allVisibleSelected ? "Deselect visible" : "Select all visible"}
          </button>
          <button type="button" className="underline" onClick={() => onSelectedChange(new Set())}>
            Clear selection
          </button>
        </div>
        <span>
          {selected.size} selected · {total} match{total === 1 ? "" : "es"}
        </span>
      </div>

      {error ? (
        <div className="rounded border border-destructive/40 bg-destructive/10 p-2 type-subheadline text-destructive">
          {error instanceof Error ? error.message : "Failed to load players"}
        </div>
      ) : null}

      <div className="h-80 overflow-auto rounded border border-border">
        {rows.length === 0 ? (
          <div className="p-4 text-center type-subheadline text-muted-foreground">
            {isFetching ? "Loading…" : "No matching players."}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                <Checkbox
                  id={`pick-${p.id}`}
                  checked={selected.has(p.id)}
                  onCheckedChange={() => onSelectedChange(toggleSelection(selected, p.id))}
                />
                <label htmlFor={`pick-${p.id}`} className="flex-1 cursor-pointer type-subheadline">
                  <div className="flex items-center gap-2 font-medium">
                    {p.name}
                    {existingIds.has(p.id) ? (
                      <Badge variant="secondary" className="type-caption-2">
                        {existingLabel}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="type-caption-1 text-muted-foreground">
                    Rating {p.rating}
                    {p.federation ? ` · ${p.federation}` : ""}
                    {p.club_name ? ` · ${p.club_name}` : ""}
                  </div>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center justify-between type-caption-1 text-muted-foreground">
        <span>
          {total === 0 ? 0 : page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{" "}
          {total}
        </span>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page === 0 || isFetching}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            Previous
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={(page + 1) * PAGE_SIZE >= total || isFetching}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
