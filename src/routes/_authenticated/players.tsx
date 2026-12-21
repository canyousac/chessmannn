import { PlayerListPendingSkeleton } from "@/components/common/RoutePendingSkeleton";
import { ClubAvatar } from "@/components/clubs/ClubAvatar";
import {
  FilterPopoverButton,
  FilterResetButton,
  FilterSearchInput,
  FilterToolbar,
} from "@/components/common/filter-toolbar";
import { logTechnicalError, toUserMessage } from "@/lib/errors/user-error";
import { toastError } from "@/lib/errors/toast";
import { Label } from "@/components/ui/label";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Plus, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  bulkCreatePlayers,
  createPlayer,
  deletePlayer,
  listPlayers,
  setPlayerArchived,
  updatePlayer,
  type Player,
} from "@/services/player/players.functions";
import { listClubOptions, type ClubOption } from "@/services/club/clubs.functions";
import type { PlayerImportRow, PlayerInput } from "@/services/player/players.schema";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { PlayersTable } from "@/components/players/PlayersTable";
import { DuplicateReviewBanner } from "@/components/players/DuplicateReviewBanner";
import { ParticipationHistoryDialog } from "@/components/players/ParticipationHistoryDialog";
import { RowActions } from "@/components/common/RowActions";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { PanelError } from "@/components/common/PanelStates";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { exportPlayersCsv, importPlayersCsv } from "@/lib/csv/players-csv";
import { listPlayerParticipation } from "@/services/player/playerParticipation.functions";
import { summarizeParticipation } from "@/lib/registration/participation";
import { downloadCsv } from "@/components/registration/hardening/downloadCsv";
import { duplicateIds as duplicateIdSet, findDuplicateGroups } from "@/lib/players/duplicates";
import { matchesRosterSearch } from "@/lib/players/roster-search";

export const Route = createFileRoute("/_authenticated/players")({
  pendingComponent: PlayerListPendingSkeleton,
  head: () => ({
    meta: [
      { title: "Players — ChessManager" },
      { name: "description", content: "Manage your organization roster of players." },
      { property: "og:title", content: "Players — ChessManager" },
      { property: "og:description", content: "Manage your organization roster of players." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlayersPage,
});

const ALL = "__all__";

function PlayersPage() {
  const qc = useQueryClient();
  const listP = useServerFn(listPlayers);
  const listC = useServerFn(listClubOptions);
  const create = useServerFn(createPlayer);
  const update = useServerFn(updatePlayer);
  const remove = useServerFn(deletePlayer);
  const archive = useServerFn(setPlayerArchived);
  const bulk = useServerFn(bulkCreatePlayers);
  const participation = useServerFn(listPlayerParticipation);

  const [search, setSearch] = useState("");
  const [clubFilter, setClubFilter] = useState<string>(ALL);
  const [showArchived, setShowArchived] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [registeredOnly, setRegisteredOnly] = useState(false);
  const [editing, setEditing] = useState<Player | null>(null);
  const [openForm, setOpenForm] = useState(false);
  const [historyFor, setHistoryFor] = useState<Player | null>(null);
  const [deleting, setDeleting] = useState<Player | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const clubsQuery = useQuery({ queryKey: ["clubs"], queryFn: () => listC({ data: undefined }) });
  const playersQuery = useQuery({
    queryKey: ["players", clubFilter, showArchived],
    queryFn: () =>
      listP({
        data: {
          clubId: clubFilter === ALL ? null : clubFilter,
          includeArchived: showArchived,
        },
      }),
  });

  const clubs: ClubOption[] = clubsQuery.data ?? [];
  const allPlayers: Player[] = useMemo(() => playersQuery.data ?? [], [playersQuery.data]);

  const playerIds = useMemo(() => allPlayers.map((p) => p.id), [allPlayers]);
  const participationQuery = useQuery({
    queryKey: ["player-participation", playerIds],
    queryFn: () => participation({ data: { playerIds } }),
    enabled: playerIds.length > 0,
  });
  const participationByPlayer = useMemo(
    () => summarizeParticipation(participationQuery.data ?? []),
    [participationQuery.data],
  );

  const duplicateGroups = useMemo(() => findDuplicateGroups(allPlayers), [allPlayers]);
  const duplicates = useMemo(() => duplicateIdSet(duplicateGroups), [duplicateGroups]);

  const players = useMemo(
    () =>
      allPlayers.filter((p) => {
        const summary = participationByPlayer.get(p.id);
        if (duplicatesOnly && !duplicates.has(p.id)) return false;
        if (registeredOnly && (summary?.total ?? 0) === 0) return false;
        return matchesRosterSearch(
          { registration_number: summary?.primaryNumber ?? null, player: p },
          search,
        );
      }),
    [allPlayers, participationByPlayer, duplicates, duplicatesOnly, registeredOnly, search],
  );

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["players"] });
    qc.invalidateQueries({ queryKey: ["clubs"] });
  };

  const createMut = useMutation({
    mutationFn: (v: PlayerInput) => create({ data: v }),
    onSuccess: () => {
      // Only the roster changes: creating a player never adds or renames a club.
      qc.invalidateQueries({ queryKey: ["players"] });
      toast.success("Player created");
      setOpenForm(false);
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });
  const updateMut = useMutation({
    mutationFn: (v: { id: string; patch: Partial<PlayerInput> }) => update({ data: v }),
    onSuccess: () => {
      invalidate();
      toast.success("Player updated");
      setEditing(null);
      setOpenForm(false);
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });
  const archiveMut = useMutation({
    mutationFn: (v: { id: string; archived: boolean }) => archive({ data: v }),
    onSuccess: (r) => {
      invalidate();
      toast.success(r.archived ? "Player archived" : "Player restored");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });
  const deleteMut = useMutation({
    mutationFn: (p: Player) => remove({ data: { id: p.id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Player deleted");
    },
    onError: (e, p) => {
      const message = toUserMessage(e, "We couldn't delete this player. Please try again.");
      logTechnicalError("player.delete", e);
      toast.error(message, {
        action: {
          label: "Archive instead",
          onClick: () => archiveMut.mutate({ id: p.id, archived: true }),
        },
      });
    },
  });
  const bulkMut = useMutation({
    mutationFn: (rows: PlayerImportRow[]) => bulk({ data: { rows } }),
    onSuccess: (r) => {
      invalidate();
      toast.success(
        r.clubsCreated > 0
          ? `Imported ${r.inserted} player(s), created ${r.clubsCreated} club(s)`
          : `Imported ${r.inserted} player(s)`,
      );
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const onImport = async (file: File) => {
    const text = await file.text();
    const parsed = importPlayersCsv(text);
    if (parsed.errors.length > 0) {
      toast.error(
        `${parsed.errors.length} row(s) skipped. First: line ${parsed.errors[0].line}: ${parsed.errors[0].message}`,
      );
    }
    if (parsed.valid.length > 0) {
      bulkMut.mutate(parsed.valid);
    }
  };

  const onExport = () => {
    downloadCsv(exportPlayersCsv(players), "players.csv");
  };

  const openEdit = (player: Player) => {
    setEditing(player);
    setOpenForm(true);
  };

  const resetFilters = () => {
    setClubFilter(ALL);
    setShowArchived(false);
    setDuplicatesOnly(false);
    setRegisteredOnly(false);
  };

  const clearSearchAndFilters = () => {
    setSearch("");
    resetFilters();
  };

  // Desktop-only convenience: put the caret in the existing search input once
  // the roster is on screen. Never on touch/narrow viewports (avoids popping
  // the on-screen keyboard) and never when something else already has focus.
  const didAutofocus = useRef(false);
  useEffect(() => {
    if (didAutofocus.current || playersQuery.isLoading || playersQuery.error) return;
    if (allPlayers.length === 0) return;
    if (typeof window === "undefined") return;
    if (!window.matchMedia?.("(min-width: 1024px) and (pointer: fine)")?.matches) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    didAutofocus.current = true;
    document.getElementById("players-search")?.focus();
  }, [allPlayers.length, playersQuery.error, playersQuery.isLoading]);

  const activeFilters =
    (clubFilter !== ALL ? 1 : 0) +
    (showArchived ? 1 : 0) +
    (duplicatesOnly ? 1 : 0) +
    (registeredOnly ? 1 : 0);

  return (
    <div className="space-y-4">
      <header className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-2xl font-semibold">Players</h1>
          <p className="text-muted-foreground type-subheadline">
            Manage all players registered with this organization.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 sm:min-h-8"
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="size-4" />
            Import CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 sm:min-h-8"
            onClick={onExport}
            disabled={players.length === 0}
          >
            <Download className="size-4" />
            Export CSV
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onImport(f);
              e.target.value = "";
            }}
          />
          <Button
            size="sm"
            className="col-span-2 min-h-11 sm:col-auto sm:min-h-8"
            onClick={() => {
              setEditing(null);
              setOpenForm(true);
            }}
          >
            <Plus className="size-4" />
            New player
          </Button>
        </div>
      </header>

      <DuplicateReviewBanner
        groups={duplicateGroups}
        playerCount={duplicates.size}
        onReview={() => setDuplicatesOnly(true)}
        onEditPlayer={(id) => {
          const player = allPlayers.find((p) => p.id === id);
          if (player) openEdit(player);
        }}
      />

      <FilterToolbar label="Player filters">
        <FilterSearchInput
          id="players-search"
          placeholder="Search players by name, phone, email or registration ID"
          value={search}
          onChange={setSearch}
        />
        <FilterPopoverButton label="Filter players" activeCount={activeFilters}>
          <div className="space-y-1">
            <Label htmlFor="players-club-filter">Club</Label>
            <Select value={clubFilter} onValueChange={setClubFilter}>
              <SelectTrigger id="players-club-filter">
                <SelectValue placeholder="All clubs" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All clubs</SelectItem>
                {clubs.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <span className="flex min-w-0 items-center gap-2">
                      <ClubAvatar clubId={c.id} name={c.name} size={24} />
                      <span className="truncate">{c.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant={registeredOnly ? "secondary" : "outline"}
            className="w-full"
            onClick={() => setRegisteredOnly((v) => !v)}
          >
            {registeredOnly ? "Any registration status" : "Only players with registrations"}
          </Button>
          <Button
            type="button"
            variant={duplicatesOnly ? "secondary" : "outline"}
            className="w-full"
            onClick={() => setDuplicatesOnly((v) => !v)}
            disabled={duplicates.size === 0}
          >
            {duplicatesOnly ? "All players" : "Only possible duplicates"}
          </Button>
          <Button
            type="button"
            variant={showArchived ? "secondary" : "outline"}
            className="w-full"
            onClick={() => setShowArchived((v) => !v)}
          >
            {showArchived ? "Hide archived" : "Show archived"}
          </Button>
          <FilterResetButton
            onClick={() => {
              setClubFilter(ALL);
              setShowArchived(false);
              setDuplicatesOnly(false);
              setRegisteredOnly(false);
            }}
          />
        </FilterPopoverButton>
      </FilterToolbar>

      {playersQuery.error ? (
        <PanelError
          message={
            playersQuery.error instanceof Error ? playersQuery.error.message : "Failed to load"
          }
          action={
            <Button variant="outline" size="sm" onClick={() => void playersQuery.refetch()}>
              Try again
            </Button>
          }
        />
      ) : null}

      {!playersQuery.isLoading && !playersQuery.error && allPlayers.length > 0 ? (
        <p className="text-muted-foreground type-caption-1" aria-live="polite">
          Showing {players.length} of {allPlayers.length} player
          {allPlayers.length === 1 ? "" : "s"}.
        </p>
      ) : null}

      <PlayersTable
        players={players}
        participation={participationByPlayer}
        participationLoading={participationQuery.isLoading}
        loading={playersQuery.isLoading}
        duplicateIds={duplicates}
        filteredEmpty={allPlayers.length > 0}
        onClearFilters={clearSearchAndFilters}
        onAddPlayer={() => {
          setEditing(null);
          setOpenForm(true);
        }}
        onShowParticipation={(player) => setHistoryFor(player)}
        renderActions={(p) => (
          <RowActions label={`More actions for ${p.name}`}>
            <DropdownMenuItem onSelect={() => openEdit(p)}>Edit player</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setHistoryFor(p)}>
              View registrations
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {p.archived_at ? (
              <DropdownMenuItem onSelect={() => archiveMut.mutate({ id: p.id, archived: false })}>
                Restore
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => archiveMut.mutate({ id: p.id, archived: true })}>
                Archive
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => setDeleting(p)}
            >
              Delete
            </DropdownMenuItem>
          </RowActions>
        )}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => {
          if (!o) setDeleting(null);
        }}
        title="Delete player"
        description={
          deleting
            ? `"${deleting.name}" will be removed from this organization, including from every tournament roster. This cannot be undone.`
            : ""
        }
        confirmLabel="Delete player"
        tone="destructive"
        busy={deleteMut.isPending}
        onConfirm={() => {
          if (deleting) deleteMut.mutate(deleting);
          setDeleting(null);
        }}
      />

      <ParticipationHistoryDialog
        open={historyFor !== null}
        onOpenChange={(o) => {
          if (!o) setHistoryFor(null);
        }}
        playerName={historyFor?.name ?? ""}
        summary={historyFor ? participationByPlayer.get(historyFor.id) : undefined}
      />

      <PlayerFormDialog
        open={openForm}
        onOpenChange={(o) => {
          setOpenForm(o);
          if (!o) setEditing(null);
        }}
        clubs={clubs}
        initial={editing}
        submitting={createMut.isPending || updateMut.isPending}
        onSubmit={(values) => {
          if (editing) updateMut.mutate({ id: editing.id, patch: values });
          else createMut.mutate(values);
        }}
      />
    </div>
  );
}
