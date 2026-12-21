import { FilterSearchInput, FilterToolbar } from "@/components/common/filter-toolbar";
import { toastError } from "@/lib/errors/toast";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PlayerPicker } from "@/components/clubs/PlayerPicker";
import { ClubLink } from "@/components/clubs/ClubLink";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { AddPlayerMenu } from "@/components/tournaments/AddPlayerMenu";
import { ImportPlayersDialog } from "@/components/tournaments/ImportPlayersDialog";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { ClubTournamentPlayers } from "@/components/clubs/ClubTournamentPlayers";
import { TournamentForm } from "@/components/tournaments/TournamentForm";
import { ArrowLeft, CalendarPlus, Download, UserPlus, Users } from "lucide-react";
import { CenterBreadcrumb, CenterTableFrame } from "@/components/registration/center/CenterShell";
import { ClubAvatar } from "@/components/clubs/ClubAvatar";
import { MobileClubDetail } from "@/components/clubs/mobile/MobileClubDetail";
import { MobileOptionSheet } from "@/components/mobile/MobileSheets";
import { useIsMobile } from "@/hooks/use-mobile";
import { createTournament, deleteTournament } from "@/services/tournament/tournaments.functions";
import { PERMANENT_DELETE_KEYWORD } from "@/lib/deletion/permanent-delete";
import { enrollPlayers } from "@/services/tournament/enrollment.functions";
import { retainAvailableIds } from "@/services/club/club-enrollment";
import type { TournamentInput } from "@/services/tournament/tournaments.schema";
import { listClubOptions } from "@/services/club/clubs.functions";
import { bulkCreatePlayers } from "@/services/player/players.functions";
import type { PlayerImportRow, PlayerInput } from "@/services/player/players.schema";
import {
  addPlayersToList,
  createPlayerForClub,
  getClub,
  listClubMembers,
  removePlayersFromList,
} from "@/services/club/clubGroups.functions";
import {
  clearVisible,
  filterPlayers,
  selectAllVisible,
  sortPlayers,
  toggleSelection,
} from "@/services/club/enrollment-sources";

export const Route = createFileRoute("/_authenticated/clubs/$id")({
  head: () => ({
    meta: [
      { title: "Club — ChessManager" },
      { name: "description", content: "Manage the players inside a reusable club." },
      { property: "og:title", content: "Club — ChessManager" },
      {
        property: "og:description",
        content: "Manage the players inside a reusable club.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ClubDetail,
});

function ClubDetail() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const getList = useServerFn(getClub);
  const listMembers = useServerFn(listClubMembers);
  const addPlayers = useServerFn(addPlayersToList);
  const removePlayers = useServerFn(removePlayersFromList);
  const clubOptions = useServerFn(listClubOptions);
  const create = useServerFn(createPlayerForClub);
  const bulkCreate = useServerFn(bulkCreatePlayers);
  const createTournamentFn = useServerFn(createTournament);
  const deleteTournamentFn = useServerFn(deleteTournament);
  const enroll = useServerFn(enrollPlayers);
  const navigate = useNavigate();

  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openAdd, setOpenAdd] = useState(false);
  const [addSelection, setAddSelection] = useState<Set<string>>(new Set());
  const [openNewPlayer, setOpenNewPlayer] = useState(false);
  const [openImport, setOpenImport] = useState(false);
  const [openTournamentForm, setOpenTournamentForm] = useState(false);
  const [tournamentSelection, setTournamentSelection] = useState<Set<string>>(new Set());
  // Mobile-only: the "Add players" option sheet behind the split button.
  const [openAddOptions, setOpenAddOptions] = useState(false);
  const isMobile = useIsMobile();

  const listQuery = useQuery({
    queryKey: ["player-list", id],
    queryFn: () => getList({ data: { id } }),
  });
  const membersQuery = useQuery({
    queryKey: ["player-list-members", id],
    queryFn: () => listMembers({ data: { id } }),
  });

  const members = useMemo(() => sortPlayers(membersQuery.data ?? []), [membersQuery.data]);
  const visible = useMemo(
    () => filterPlayers(members, { search: search || undefined }),
    [members, search],
  );
  const memberIds = useMemo(() => new Set(members.map((m) => m.id)), [members]);
  const existingNames = useMemo(
    () => new Set(members.map((m) => m.name.trim().toLowerCase())),
    [members],
  );

  const clubsQuery = useQuery({ queryKey: ["club-options"], queryFn: () => clubOptions({}) });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["player-list-members", id] });
    qc.invalidateQueries({ queryKey: ["player-list", id] });
    qc.invalidateQueries({ queryKey: ["clubs"] });
    qc.invalidateQueries({ queryKey: ["players"] });
  };
  // Adding one new player changes this club's membership and the organization
  // roster; the club catalogue itself is untouched, so it is left alone.
  const invalidateMembers = () => {
    qc.invalidateQueries({ queryKey: ["player-list-members", id] });
    qc.invalidateQueries({ queryKey: ["player-list", id] });
    qc.invalidateQueries({ queryKey: ["players"] });
  };

  const addMut = useMutation({
    mutationFn: (ids: string[]) => addPlayers({ data: { club_id: id, player_ids: ids } }),
    onSuccess: (r) => {
      invalidate();
      setOpenAdd(false);
      setAddSelection(new Set());
      toast.success(`Added ${r.added} player(s)`);
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const removeMut = useMutation({
    mutationFn: (ids: string[]) => removePlayers({ data: { club_id: id, player_ids: ids } }),
    onSuccess: (r) => {
      invalidate();
      setSelected(new Set());
      toast.success(`Removed ${r.removed} player(s)`);
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  // Creation and club membership happen in one server round trip; the same
  // canonical insert and membership rules apply.
  const newPlayerMut = useMutation({
    mutationFn: (values: PlayerInput) => create({ data: { club_id: id, player: values } }),
    onSuccess: (player) => {
      invalidateMembers();
      setOpenNewPlayer(false);
      toast.success(`${player.name} added to this club`);
    },
    onError: (e) => toastError(e, "We couldn't add this player. Please try again."),
  });

  // Same importer as Tournament → Players: parsing, validation, duplicate
  // review and bulk creation are unchanged; only the follow-up differs.
  const importMut = useMutation({
    mutationFn: async (rows: PlayerImportRow[]) => {
      const created = await bulkCreate({
        data: {
          rows: rows.map((row) => ({
            ...row,
            club_id: row.club_id ?? (row.club_name ? null : id),
          })),
        },
      });
      if (created.ids.length > 0) {
        await addPlayers({ data: { club_id: id, player_ids: created.ids } });
      }
      return created;
    },
    onSuccess: (r) => {
      invalidate();
      setOpenImport(false);
      toast.success(`Imported ${r.ids.length} player(s) into this club`);
    },
    onError: (e) => toastError(e, "We couldn't import that file. Please check it and try again."),
  });

  /**
   * Opens the existing create-tournament dialog with every current club member
   * preselected. The club stays a read-only source of that initial selection.
   */
  const openCreateTournament = () => {
    setTournamentSelection(new Set(members.map((m) => m.id)));
    setOpenTournamentForm(true);
  };

  // Reuses the production createTournament + enrollPlayers server functions.
  // Selected ids are revalidated against fresh club membership immediately
  // before enrollment, and a failed enrollment rolls the tournament back so the
  // organizer never lands on a misleading half-created tournament.
  const createWithPlayersMut = useMutation({
    mutationFn: async (values: TournamentInput) => {
      const tournament = await createTournamentFn({ data: values });
      const ids = Array.from(tournamentSelection);
      if (ids.length > 0) {
        try {
          const fresh = await listMembers({ data: { id } });
          const available = new Set(fresh.map((m) => m.id));
          const playerIds = retainAvailableIds(ids, available);
          if (playerIds.length > 0) {
            await enroll({ data: { tournament_id: tournament.id, player_ids: playerIds } });
          }
        } catch (error) {
          // Automatic rollback of the tournament this mutation just created:
          // no user data exists yet, and the server still requires the same
          // destructive confirmation value as an organizer-typed delete.
          await deleteTournamentFn({
            data: { id: tournament.id, confirmation: PERMANENT_DELETE_KEYWORD },
          }).catch(() => undefined);
          throw error;
        }
      }
      return tournament;
    },
    onSuccess: (tournament) => {
      qc.invalidateQueries({ queryKey: ["tournaments"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setOpenTournamentForm(false);
      toast.success(`${tournament.name} created`);
      void navigate({
        to: "/tournaments/$slug",
        params: { slug: tournament.slug },
        search: { tab: "players" as const },
      });
    },
    onError: (e) => toastError(e, "We couldn't create the tournament. Please try again."),
  });

  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));

  // Shared dialogs: identical instances on desktop and mobile.
  const dialogs = (
    <>
      <Dialog open={openAdd} onOpenChange={setOpenAdd}>
        <DialogContent className="w-[min(900px,calc(100vw-2rem))] max-w-none">
          <DialogHeader>
            <DialogTitle>Add players to club</DialogTitle>
          </DialogHeader>

          <DialogBody className="space-y-4">
            <PlayerPicker
              existingIds={memberIds}
              existingLabel="In club"
              selected={addSelection}
              onSelectedChange={setAddSelection}
            />
          </DialogBody>
          <DialogFooter>
            <Button
              disabled={addSelection.size === 0 || addMut.isPending}
              onClick={() => addMut.mutate(Array.from(addSelection))}
            >
              Add ({addSelection.size})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PlayerFormDialog
        open={openNewPlayer}
        onOpenChange={setOpenNewPlayer}
        clubs={clubsQuery.data ?? []}
        defaultClubId={id}
        submitting={newPlayerMut.isPending}
        onSubmit={(values) => newPlayerMut.mutate(values)}
        alternativeActions={[
          {
            label: "Import players",
            onSelect: () => {
              setOpenNewPlayer(false);
              setOpenImport(true);
            },
          },
          {
            label: "Add existing players",
            onSelect: () => {
              setOpenNewPlayer(false);
              setOpenAdd(true);
            },
          },
        ]}
      />

      <TournamentForm
        open={openTournamentForm}
        onOpenChange={setOpenTournamentForm}
        submitting={createWithPlayersMut.isPending}
        submitLabel="Create tournament"
        onSubmit={(values) => createWithPlayersMut.mutate(values)}
        extraSection={
          <ClubTournamentPlayers
            clubName={listQuery.data?.name ?? "Club"}
            members={members}
            loading={membersQuery.isLoading}
            selected={tournamentSelection}
            onSelectedChange={setTournamentSelection}
          />
        }
      />

      <ImportPlayersDialog
        open={openImport}
        onOpenChange={setOpenImport}
        existingNames={existingNames}
        submitting={importMut.isPending}
        onConfirm={(rows) => importMut.mutate(rows)}
      />
    </>
  );

  // Mobile club detail. Same queries, mutations and dialogs as desktop.
  if (isMobile) {
    return (
      <>
        <MobileClubDetail
          clubId={id}
          clubName={listQuery.data?.name ?? "Club"}
          clubDescription={listQuery.data?.description ?? null}
          memberCount={members.length}
          players={visible}
          loading={membersQuery.isLoading}
          search={search}
          onSearchChange={setSearch}
          selected={selected}
          onToggle={(playerId) => setSelected(toggleSelection(selected, playerId))}
          onRemoveSelected={() => removeMut.mutate(Array.from(selected))}
          removing={removeMut.isPending}
          onAddPlayer={() => setOpenNewPlayer(true)}
          onOpenAddOptions={() => setOpenAddOptions(true)}
          onCreateTournament={openCreateTournament}
        />
        <MobileOptionSheet
          open={openAddOptions}
          onOpenChange={setOpenAddOptions}
          title="Add players"
          items={[
            { label: "Add player", icon: UserPlus, onSelect: () => setOpenNewPlayer(true) },
            { label: "Import players", icon: Download, onSelect: () => setOpenImport(true) },
            { label: "Add existing players", icon: Users, onSelect: () => setOpenAdd(true) },
          ]}
        />
        {dialogs}
      </>
    );
  }

  return (
    <div className="space-y-4">
      <CenterBreadcrumb
        items={[
          <Link key="root" to="/clubs">
            Clubs
          </Link>,
          listQuery.data?.name ?? "Club",
        ]}
      />

      <Link
        to="/clubs"
        className="inline-flex items-center gap-1.5 type-caption-1 text-text-muted hover:text-text-secondary"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Back to clubs
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-3">
          <ClubAvatar clubId={id} name={listQuery.data?.name ?? "Club"} size={40} />
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold">{listQuery.data?.name ?? "Club"}</h1>
            {listQuery.data?.description ? (
              <p className="type-subheadline text-muted-foreground">{listQuery.data.description}</p>
            ) : null}
            <p className="type-subheadline text-muted-foreground">{members.length} player(s)</p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <AddPlayerMenu
            onAddPlayer={() => setOpenNewPlayer(true)}
            onImportPlayers={() => setOpenImport(true)}
            onAddExisting={() => setOpenAdd(true)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="press h-8 min-w-0 flex-1 gap-1.5 px-3.5 type-footnote sm:flex-none"
            onClick={openCreateTournament}
          >
            <CalendarPlus className="size-4" aria-hidden="true" />
            Create tournament
          </Button>
        </div>
      </div>

      <FilterToolbar label="Player filters">
        <FilterSearchInput
          id="player-list-members-search"
          placeholder="Search players in this club"
          value={search}
          onChange={setSearch}
        />
        <Button
          variant="destructive"
          size="sm"
          disabled={selected.size === 0 || removeMut.isPending}
          onClick={() => removeMut.mutate(Array.from(selected))}
        >
          Remove selected ({selected.size})
        </Button>
      </FilterToolbar>

      <CenterTableFrame className="hidden bg-surface-0 sm:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all players"
                  checked={
                    allVisibleSelected
                      ? true
                      : visible.some((p) => selected.has(p.id))
                        ? "indeterminate"
                        : false
                  }
                  onCheckedChange={() =>
                    setSelected(
                      allVisibleSelected
                        ? clearVisible(selected, visible)
                        : selectAllVisible(selected, visible),
                    )
                  }
                />
              </TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="w-24 text-right">Rating</TableHead>
              <TableHead className="hidden w-28 lg:table-cell">Federation</TableHead>
              <TableHead className="hidden w-40 lg:table-cell">Club</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {membersQuery.isLoading ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="text-center type-subheadline text-muted-foreground"
                >
                  Loading…
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="text-center type-subheadline text-muted-foreground"
                >
                  No players in this list.
                </TableCell>
              </TableRow>
            ) : (
              visible.map((p) => (
                <TableRow
                  key={p.id}
                  tabIndex={0}
                  className="outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${p.name}`}
                      checked={selected.has(p.id)}
                      onCheckedChange={() => setSelected(toggleSelection(selected, p.id))}
                    />
                  </TableCell>
                  <TableCell className="max-w-0 py-3">
                    <span className="flex min-w-0 items-center gap-3">
                      <PlayerAvatar
                        name={p.name}
                        playerId={p.id}
                        avatarSlug={p.avatar_slug ?? null}
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium" title={p.name}>
                          {p.name}
                        </span>
                        <span className="text-muted-foreground block truncate type-caption-1 lg:hidden">
                          {p.federation ?? "—"}
                          {p.club_name ? ` · ${p.club_name}` : ""}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {p.rating > 0 ? p.rating : "—"}
                  </TableCell>
                  <TableCell className="hidden truncate lg:table-cell">
                    {p.federation ?? "—"}
                  </TableCell>
                  <TableCell className="hidden truncate lg:table-cell">
                    <ClubLink clubId={p.club_id} clubName={p.club_name} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CenterTableFrame>

      {dialogs}
    </div>
  );
}
