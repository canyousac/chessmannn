// Tournament-scoped player management.
//
// Architecture: this panel is a *consumer* of the canonical player-management
// functionality used by Organization → Players. It owns nothing about player
// profiles — the edit form (`PlayerFormDialog`), update/archive/delete server
// functions, validation and safety rules all come from `@/services/player`.
// What it adds is tournament context: roster-scoped search, the enrollment
// (remove-from-tournament) action, this tournament's registration number and
// the server-authoritative check-in state.
//
// Responsive representation follows the approved Players model — horizontal
// scrolling is never the primary answer:
//   <640px    → player cards
//   640-1023  → reduced table: Seed / Name (+ folded detail) / Participation / Actions
//   1024px+   → full table with every configured column

import {
  FilterSearchInput,
  FilterToolbar,
  SortPopoverButton,
} from "@/components/common/filter-toolbar";
import { ROSTER_SORT_OPTIONS, sortRoster, type RosterSort } from "@/lib/players/roster-sort";
import { toastError } from "@/lib/errors/toast";
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { PlayerActionsMenu } from "@/components/tournaments/PlayerActionsMenu";
import { listRounds } from "@/services/round/rounds.functions";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { PanelEmpty } from "@/components/common/PanelStates";
import { TournamentPlayersEmpty } from "@/components/tournaments/TournamentPlayersEmpty";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { ClubLink } from "@/components/clubs/ClubLink";
import { SelectedPlayersClubMenu } from "@/components/clubs/SelectedPlayersClubMenu";
import { EventPlayerSelectionBar } from "@/components/events/EventPlayerSelectionBar";
import { usePlayerDetailsExport } from "@/components/players/usePlayerDetailsExport";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { listClubOptions, type ClubOption } from "@/services/club/clubs.functions";
import { updatePlayer, type Player } from "@/services/player/players.functions";
import type { PlayerInput } from "@/services/player/players.schema";
import {
  reinstatePlayer,
  withdrawPlayer,
  type EnrolledPlayer,
} from "@/services/tournament/enrollment.functions";
import { correctionMessage, type WithdrawalCorrection } from "@/lib/tournaments/withdrawal";
import { filterRoster } from "@/lib/players/roster-search";
import { togglePlayerSelection, toggleVisiblePlayers } from "@/lib/players/selection";
import {
  getTournamentPlayerFieldVisibility,
  formatPlayerFieldValue,
  type TournamentPlayerFieldVisibility,
} from "@/lib/tournaments/player-fields";
import { getTournamentPlayerFields } from "@/services/tournament/playerFields.functions";
import { CheckInBulkBar } from "@/components/checkin/CheckInBulkBar";
import { CheckInBulkDialog } from "@/components/checkin/CheckInBulkDialog";
import { CheckInScannerDialog } from "@/components/checkin/CheckInScannerDialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useTournamentCheckIn } from "@/hooks/useTournamentCheckIn";
import { isConfirmed, isPresent, type AttendanceRow } from "@/lib/checkin/attendance";
import { QrCode, ArrowLeftRight } from "lucide-react";

interface Props {
  tournamentId: string;
  enrollments: EnrolledPlayer[];
  onRemove: (enrollmentId: string, playerName: string) => void;
  onRosterChanged: () => void;
  onAddPlayer?: () => void;
  onImportPlayers?: () => void;
  /** TRUE hides every per-player action. Used for view-only roster access. */
  readOnly?: boolean;
  /**
   * With `readOnly`: still allow multi-select and "Edit player" (Arbiters with
   * the Players permission). Structural actions (remove/archive/delete/clubs)
   * stay hidden; the database re-checks every edit.
   */
  canEditPlayers?: boolean;
  /** Check-in permission; registration rows still decide whether controls appear. */
  checkInEnabled?: boolean;
  tournamentStatus?: string;
  onCheckInChanged?: () => void;
}

/** The canonical `Player` shape the shared edit form expects. */
function toPlayer(e: EnrolledPlayer): Player {
  return {
    id: e.player.id,
    organization_id: "",
    name: e.player.name,
    rating: e.player.rating,
    gender: e.player.gender,
    dob: e.player.dob,
    phone: e.player.phone,
    email: e.player.email,
    federation: e.player.federation,
    club_id: e.player.club_id,
    club_name: e.player.club_name,
    player_type: e.player.player_type,
    external_id: e.player.external_id,
    archived_at: e.player.archived_at,
    created_at: "",
    updated_at: "",
  };
}

/** The extra configured fields folded into one line on the reduced/mobile tiers. */
function extraFieldEntries(e: EnrolledPlayer, visible: TournamentPlayerFieldVisibility): string[] {
  const entries: string[] = [];
  if (visible.rating) entries.push(`Rating ${formatPlayerFieldValue(e.player.rating)}`);
  if (visible.federation) entries.push(formatPlayerFieldValue(e.player.federation));
  // Club is rendered separately on those tiers so the name stays tappable.
  if (visible.club && !e.player.club_id) entries.push(formatPlayerFieldValue(e.player.club_name));
  if (visible.gender) entries.push(formatPlayerFieldValue(e.player.gender));
  if (visible.dob) entries.push(formatPlayerFieldValue(e.player.dob));
  if (visible.externalId) entries.push(formatPlayerFieldValue(e.player.external_id));
  return entries;
}

function RosterName({ e }: { e: EnrolledPlayer }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="truncate font-medium" title={e.player.name}>
        {e.player.name}
      </span>
      {e.player.archived_at ? (
        <span className="text-text-muted type-caption-1 uppercase">Archived</span>
      ) : null}
      {!e.is_active ? (
        <span className="text-text-muted type-caption-1 uppercase">
          Withdrawn{e.withdrawn_round ? ` from round ${e.withdrawn_round}` : ""}
        </span>
      ) : null}
    </div>
  );
}

export function TournamentPlayersPanel({
  tournamentId,
  enrollments,
  onRemove,
  onRosterChanged,
  onAddPlayer,
  onImportPlayers,
  readOnly: viewOnly = false,
  canEditPlayers = false,
  checkInEnabled = false,
  tournamentStatus,
  onCheckInChanged,
}: Props) {
  // `readOnly` below = no full selection/edit (view-only roster). Structural
  // actions additionally require `!viewOnly`.
  const readOnly = viewOnly && !canEditPlayers;
  const qc = useQueryClient();
  const update = useServerFn(updatePlayer);
  const roundsFn = useServerFn(listRounds);
  const withdrawFn = useServerFn(withdrawPlayer);
  const reinstateFn = useServerFn(reinstatePlayer);
  const [withdrawTarget, setWithdrawTarget] = useState<EnrolledPlayer | null>(null);
  const [withdrawCorrection, setWithdrawCorrection] = useState<{
    correction: WithdrawalCorrection;
    round: number;
  } | null>(null);
  const clubsFn = useServerFn(listClubOptions);
  const fieldsFn = useServerFn(getTournamentPlayerFields);

  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<RosterSort>("seed");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [editing, setEditing] = useState<Player | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const checkIn = useTournamentCheckIn(tournamentId, checkInEnabled);
  const attendanceByPlayerId = useMemo(
    () =>
      new Map(
        checkIn.rows.flatMap((row) => (row.player_id ? [[row.player_id, row] as const] : [])),
      ),
    [checkIn.rows],
  );
  // Use the existing independently authorized round read; unknown history
  // never exposes Remove, and the unenroll server still re-checks at write time.
  const historyQuery = useQuery({
    queryKey: ["rounds", tournamentId],
    queryFn: () => roundsFn({ data: { tournament_id: tournamentId } }),
    enabled: !viewOnly,
  });
  const playersWithHistory = useMemo(
    () =>
      new Set(
        (historyQuery.data ?? []).flatMap((round) => [
          ...(round.bye_player_id ? [round.bye_player_id] : []),
          ...round.pairings.flatMap((pairing) =>
            [pairing.white_player_id, pairing.black_player_id].filter(
              (id): id is string => id !== null,
            ),
          ),
        ]),
      ),
    [historyQuery.data],
  );
  const attendancePendingRef = useRef(new Set<string>());
  const [attendancePending, setAttendancePending] = useState<ReadonlySet<string>>(new Set());
  const usesCheckIn = checkInEnabled && checkIn.rows.length > 0;
  const checkInLocked = tournamentStatus === "completed" || tournamentStatus === "archived";
  // Multi-select check-in: same eligibility as the per-row manual action.
  const canSelect = usesCheckIn && !checkInLocked;
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);

  const selectableAttendance = (e: EnrolledPlayer): AttendanceRow | null => {
    const attendance = attendanceByPlayerId.get(e.player_id);
    return attendance && isConfirmed(attendance) && !attendance.checked_in ? attendance : null;
  };

  const clubsQuery = useQuery({
    queryKey: ["clubs"],
    queryFn: () => clubsFn({ data: undefined }),
  });
  const clubs: ClubOption[] = clubsQuery.data ?? [];

  // Column set is decided by the tournament's configuration (server
  // authoritative), never by whether individual players happen to have values.
  const fieldsQuery = useQuery({
    queryKey: ["tournament-player-fields", tournamentId],
    queryFn: () => fieldsFn({ data: { tournament_id: tournamentId } }),
    staleTime: 60_000,
  });
  const visible = getTournamentPlayerFieldVisibility(fieldsQuery.data);

  // Search never leaves this tournament's roster.
  const rows = useMemo(
    () =>
      sortRoster(filterRoster(enrollments, search), sort, sortDirection, (id) =>
        isPresent(attendanceByPlayerId.get(id)),
      ),
    [enrollments, search, sort, sortDirection, attendanceByPlayerId],
  );

  // Selection for bulk check-in, scoped to the filtered rows on screen.
  const visibleSelectableIds = useMemo(
    () =>
      canSelect
        ? rows
            .map((e) => selectableAttendance(e)?.registration_id)
            .filter((id): id is string => id !== undefined)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canSelect, rows, attendanceByPlayerId],
  );
  // The selection column only exists when at least one visible row is actually
  // selectable; otherwise it would be a dead column of empty slots.
  const hasSelectableRows = canSelect && visibleSelectableIds.length > 0;
  const allVisibleSelected =
    visibleSelectableIds.length > 0 &&
    visibleSelectableIds.every((id) => checkIn.selectedIds.has(id));
  const someVisibleSelected = visibleSelectableIds.some((id) => checkIn.selectedIds.has(id));
  const toggleAllVisibleRows = () => {
    for (const id of visibleSelectableIds) {
      const selected = checkIn.selectedIds.has(id);
      if (allVisibleSelected ? selected : !selected) checkIn.toggleSelected(id);
    }
  };

  const selectionCheckbox = (e: EnrolledPlayer, touch = false) => {
    if (!canSelect) return null;
    const attendance = selectableAttendance(e);
    // Only selectable players render a checkbox at all — an empty cell beats a
    // permanently disabled control the user cannot interact with.
    if (!attendance) return null;
    return (
      <Checkbox
        aria-label={`Select ${e.player.name} for check-in`}
        className={touch ? "size-5" : undefined}
        checked={checkIn.selectedIds.has(attendance.registration_id)}
        onCheckedChange={() => checkIn.toggleSelected(attendance.registration_id)}
      />
    );
  };

  // Club selection: independent of check-in. Every enrolled player can be
  // picked; the ⋯ menu adds the selection to a club or creates a new one.
  const [clubSelected, setClubSelected] = useState<Set<string>>(new Set());
  const visibleClubIds = useMemo(() => rows.map((e) => e.player.id).filter(Boolean), [rows]);
  const someClubSelected = visibleClubIds.some((id) => clubSelected.has(id));
  const allClubSelected =
    visibleClubIds.length > 0 && visibleClubIds.every((id) => clubSelected.has(id));
  const toggleClub = (id: string) => {
    setClubSelected((prev) => togglePlayerSelection(prev, id));
    const enrollment = enrollments.find((e) => e.player.id === id);
    const attendance = enrollment && canSelect ? selectableAttendance(enrollment) : null;
    if (attendance) {
      const selected = clubSelected.has(id);
      if (checkIn.selectedIds.has(attendance.registration_id) === selected) {
        checkIn.toggleSelected(attendance.registration_id);
      }
    }
  };
  const toggleAllClubVisible = () => {
    setClubSelected((prev) => toggleVisiblePlayers(prev, visibleClubIds));
    if (canSelect) {
      for (const e of rows) {
        const attendance = selectableAttendance(e);
        if (attendance && checkIn.selectedIds.has(attendance.registration_id) === allClubSelected) {
          checkIn.toggleSelected(attendance.registration_id);
        }
      }
    }
  };
  const clearPlayerSelection = () => {
    setClubSelected(new Set());
    checkIn.clearSelection();
  };
  const selectMatchingPlayers = () => {
    setClubSelected((prev) => new Set([...prev, ...visibleClubIds]));
    if (canSelect) {
      for (const id of visibleSelectableIds) {
        if (!checkIn.selectedIds.has(id)) checkIn.toggleSelected(id);
      }
    }
  };
  const clubCheckbox = (e: EnrolledPlayer) => (
    <Checkbox
      aria-label={`Select ${e.player.name}`}
      checked={clubSelected.has(e.player.id)}
      onCheckedChange={() => toggleClub(e.player.id)}
    />
  );

  const { exportSelected, exportDialog } = usePlayerDetailsExport("tournament", tournamentId, () =>
    enrollments.filter((e) => clubSelected.has(e.player.id)).map((e) => e.player.id),
  );

  const afterPlayerChange = () => {
    onRosterChanged();
    qc.invalidateQueries({ queryKey: ["players"] });
    qc.invalidateQueries({ queryKey: ["player-participation"] });
  };

  const updateMut = useMutation({
    mutationFn: (v: { id: string; patch: Partial<PlayerInput> }) => update({ data: v }),
    onSuccess: () => {
      afterPlayerChange();
      toast.success("Player updated");
      setEditing(null);
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const closeWithdraw = () => {
    setWithdrawTarget(null);
    setWithdrawCorrection(null);
  };

  const withdrawMut = useMutation({
    mutationFn: (v: { id: string; acknowledge: boolean }) =>
      withdrawFn({ data: { id: v.id, acknowledge_paired_round: v.acknowledge } }),
    onSuccess: (plan) => {
      if (plan.kind === "needs_acknowledgement") {
        setWithdrawCorrection({ correction: plan.correction, round: plan.affectedRound });
        return;
      }
      afterPlayerChange();
      if (plan.kind === "already_withdrawn") {
        toast.success("Player was already withdrawn");
      } else if (plan.correction) {
        toast.success("Player withdrawn", {
          description: correctionMessage(plan.correction, plan.affectedRound),
          duration: 10000,
        });
      } else {
        toast.success(`Player withdrawn from round ${plan.effectiveRound}`);
      }
      closeWithdraw();
    },
    onError: (e) => toastError(e, "We couldn't withdraw this player. Please try again."),
  });

  const reinstateMut = useMutation({
    mutationFn: (id: string) => reinstateFn({ data: { id } }),
    onSuccess: () => {
      afterPlayerChange();
      toast.success("Player reinstated for future rounds");
    },
    onError: (e) => toastError(e, "We couldn't reinstate this player. Please try again."),
  });

  const setAttendance = async (
    e: EnrolledPlayer,
    attendance: AttendanceRow,
    present: boolean,
    showUndo = true,
  ) => {
    if (
      attendancePendingRef.current.has(e.player_id) ||
      checkIn.isBulkCheckingIn ||
      checkInLocked ||
      !e.is_active ||
      !usesCheckIn ||
      !isConfirmed(attendance)
    )
      return;
    attendancePendingRef.current.add(e.player_id);
    setAttendancePending(new Set(attendancePendingRef.current));
    try {
      const outcome = present
        ? await checkIn.checkInPlayer(attendance.registration_id, "manual")
        : await checkIn.undoCheckIn(attendance.registration_id);
      if (outcome.kind === "error") {
        toast.error(outcome.message);
        return;
      }
      onCheckInChanged?.();
      toast.success(`${e.player.name} ${present ? "checked in" : "marked not here"}`, {
        duration: 8000,
        ...(showUndo
          ? {
              action: {
                label: "Undo",
                onClick: () => {
                  void setAttendance(e, attendance, !present, false);
                },
              },
            }
          : {}),
      });
    } finally {
      attendancePendingRef.current.delete(e.player_id);
      setAttendancePending(new Set(attendancePendingRef.current));
    }
  };

  const participation = (e: EnrolledPlayer) => {
    if (!e.is_active)
      return (
        <span className="ep-attendance ep-attendance-withdrawn">
          Withdrawn{e.withdrawn_round ? ` (R${e.withdrawn_round}+)` : ""}
        </span>
      );
    const attendance = attendanceByPlayerId.get(e.player_id);
    const present = isPresent(attendance);
    const label = present ? "Ready" : "Not here";
    const className = `ep-attendance ${present ? "ep-attendance-ready" : "ep-attendance-absent"}`;
    if (!usesCheckIn || !attendance || !isConfirmed(attendance) || checkInLocked) {
      return <span className={className}>{label}</span>;
    }
    return (
      <Button
        type="button"
        variant="ghost"
        className={className}
        disabled={attendancePending.has(e.player_id) || checkIn.isBulkCheckingIn}
        aria-label={`${e.player.name}: ${label}. ${present ? "Mark not here" : "Check in"}`}
        onClick={() => void setAttendance(e, attendance, !present)}
      >
        {label}
        <ArrowLeftRight aria-hidden="true" className="size-3 opacity-60" />
      </Button>
    );
  };

  const rowActions = (e: EnrolledPlayer) => (
    <PlayerActionsMenu
      name={e.player.name}
      withdrawn={!e.is_active}
      busy={withdrawMut.isPending || reinstateMut.isPending}
      onEdit={readOnly ? undefined : () => setEditing(toPlayer(e))}
      onWithdraw={viewOnly ? undefined : () => setWithdrawTarget(e)}
      onReinstate={viewOnly ? undefined : () => reinstateMut.mutate(e.id)}
      onRemove={
        !viewOnly &&
        historyQuery.isSuccess &&
        !historyQuery.isFetching &&
        !playersWithHistory.has(e.player_id) &&
        !e.has_received_bye
          ? () => onRemove(e.id, e.player.name)
          : undefined
      }
    />
  );

  const isTrueEmpty = enrollments.length === 0;
  const isFilteredEmpty = !isTrueEmpty && rows.length === 0;

  return (
    <div className="event-players-reference space-y-3">
      {exportDialog}
      <FilterToolbar label="Tournament player filters">
        <FilterSearchInput
          id="tournament-players-search"
          placeholder="Search player, registration no., ID, federation, phone"
          label="Search tournament players"
          value={search}
          onChange={setSearch}
        />
        {search ? (
          <span className="text-muted-foreground type-caption-1">
            {rows.length} of {enrollments.length}
          </span>
        ) : null}
        <SortPopoverButton
          label="Sort tournament players"
          sort={sort}
          options={ROSTER_SORT_OPTIONS}
          onSortChange={(next) => {
            const option = ROSTER_SORT_OPTIONS.find((item) => item.value === next);
            if (option) setSort(option.value);
          }}
          direction={sortDirection}
          onDirectionChange={setSortDirection}
        />
        {usesCheckIn ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 shrink-0 sm:min-h-9"
            disabled={checkInLocked}
            onClick={() => setScannerOpen(true)}
          >
            <QrCode aria-hidden="true" />
            Check-in
          </Button>
        ) : null}
      </FilterToolbar>

      {isTrueEmpty ? (
        onAddPlayer && onImportPlayers ? (
          <TournamentPlayersEmpty onAddPlayer={onAddPlayer} onImportPlayers={onImportPlayers} />
        ) : (
          <PanelEmpty
            title="No players enrolled yet."
            description="Add players individually or import a CSV/Excel file for bulk enrollment."
          />
        )
      ) : isFilteredEmpty ? (
        <PanelEmpty
          title={`No players in this tournament match "${search}".`}
          description="Clear the search to see the full roster."
          action={
            <Button
              variant="outline"
              size="sm"
              className="press h-8 px-3 type-footnote"
              onClick={() => setSearch("")}
            >
              Clear search
            </Button>
          }
        />
      ) : (
        <>
          <section
            className="ep-table @container min-w-0 rounded-[28px] p-3 sm:p-5"
            aria-label="Tournament players"
          >
            <div className="ep-muted mb-3 flex items-center gap-3 px-3.5 text-sm @[760px]:grid @[760px]:grid-cols-[44px_minmax(180px,2fr)_minmax(110px,1fr)_100px_minmax(160px,1.2fr)_auto]">
              <span className="flex items-center">
                {!readOnly ? (
                  <Checkbox
                    aria-label="Select all players"
                    checked={allClubSelected ? true : someClubSelected ? "indeterminate" : false}
                    onCheckedChange={toggleAllClubVisible}
                  />
                ) : hasSelectableRows ? (
                  <Checkbox
                    aria-label="Select all eligible players"
                    checked={
                      allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false
                    }
                    onCheckedChange={toggleAllVisibleRows}
                  />
                ) : null}
              </span>
              <span className="@[760px]:hidden">{rows.length} players</span>
              <span className="hidden @[760px]:inline">Player ({rows.length})</span>
              <span className="hidden @[760px]:inline">
                {visible.registrationNumber ? "Registration no." : ""}
              </span>
              <span className="hidden @[760px]:inline">{visible.rating ? "Rating" : ""}</span>
              <span className="hidden @[760px]:inline">Status</span>
              <span className="hidden w-9 @[760px]:inline" />
            </div>
            <ul className="space-y-1.5">
              {rows.map((e) => {
                const extra = extraFieldEntries(e, { ...visible, rating: false }).filter(
                  (v) => v !== "—",
                );
                const selected = !readOnly
                  ? clubSelected.has(e.player.id)
                  : checkIn.selectedIds.has(
                      attendanceByPlayerId.get(e.player_id)?.registration_id ?? "",
                    );
                return (
                  <li
                    key={e.id}
                    onClick={(event) => {
                      if (
                        (event.target as HTMLElement).closest(
                          "button,a,input,[role=checkbox],[role=menuitem]",
                        )
                      )
                        return;
                      if (!readOnly) toggleClub(e.player.id);
                      else {
                        const attendance = canSelect ? selectableAttendance(e) : null;
                        if (attendance) checkIn.toggleSelected(attendance.registration_id);
                      }
                    }}
                    className={`ep-row grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 rounded-[22px] px-3.5 py-2.5 transition-colors @[760px]:grid-cols-[44px_minmax(180px,2fr)_minmax(110px,1fr)_100px_minmax(160px,1.2fr)_auto] @[760px]:items-center ${!readOnly || hasSelectableRows ? "cursor-pointer" : ""} ${selected ? "ep-row-selected" : ""}`}
                  >
                    <span className="flex items-center">
                      {!readOnly ? clubCheckbox(e) : selectionCheckbox(e)}
                    </span>
                    <div className="flex min-w-0 items-center gap-3">
                      <PlayerAvatar
                        className="ep-avatar"
                        name={e.player.name}
                        playerId={e.player.id}
                        avatarSlug={e.player.avatar_slug}
                      />
                      <div className="min-w-0">
                        <RosterName e={e} />
                      </div>
                    </div>
                    <div className="ep-muted col-start-2 row-start-2 min-w-0 text-sm @[760px]:col-start-auto @[760px]:row-start-auto">
                      {visible.registrationNumber && e.registration_number ? (
                        <p className="truncate font-mono" title={e.registration_number}>
                          {e.registration_number}
                        </p>
                      ) : null}
                      {extra.length > 0 ? (
                        <p className="break-words text-xs">{extra.join(" · ")}</p>
                      ) : null}
                      {visible.club && e.player.club_id ? (
                        <ClubLink clubId={e.player.club_id} clubName={e.player.club_name} />
                      ) : null}
                    </div>
                    <span className="col-start-3 row-start-2 self-center text-right @[760px]:col-start-auto @[760px]:row-start-auto @[760px]:text-left">
                      {visible.rating ? (
                        <span className={e.player.rating ? "font-semibold" : "ep-muted"}>
                          {e.player.rating || "Unrated"}
                        </span>
                      ) : null}
                    </span>
                    <div className="col-span-2 col-start-2 flex flex-wrap items-center gap-1.5 @[760px]:col-span-1 @[760px]:col-start-auto">
                      {participation(e)}
                    </div>
                    <div className="col-start-3 row-start-1 justify-self-end @[760px]:col-start-auto @[760px]:row-start-auto">
                      {rowActions(e)}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      {!readOnly && clubSelected.size > 0 ? (
        !viewOnly ? (
          <SelectedPlayersClubMenu
            playerIds={[...clubSelected]}
            onDone={clearPlayerSelection}
            onExport={exportSelected}
            renderActions={({ onAddToClub, onCreateClub, disabled }) => (
              <EventPlayerSelectionBar
                roster
                count={clubSelected.size}
                awaiting={0}
                assigned={clubSelected.size}
                matching={rows.length}
                tournaments={[]}
                busy={checkIn.isBulkCheckingIn}
                clubsDisabled={disabled}
                checkInEligible={canSelect ? checkIn.bulkPlan.eligible.length : 0}
                onClear={clearPlayerSelection}
                onCheckIn={() => setBulkDialogOpen(true)}
                onExport={exportSelected}
                onSelectMatching={selectMatchingPlayers}
                onAddToClub={onAddToClub}
                onCreateClub={onCreateClub}
                onAdd={() => {}}
                onRemove={() => {}}
              />
            )}
          />
        ) : (
          <EventPlayerSelectionBar
            roster
            count={clubSelected.size}
            awaiting={0}
            assigned={0}
            matching={rows.length}
            tournaments={[]}
            busy={checkIn.isBulkCheckingIn}
            checkInEligible={canSelect ? checkIn.bulkPlan.eligible.length : 0}
            onClear={clearPlayerSelection}
            onCheckIn={() => setBulkDialogOpen(true)}
            onSelectMatching={selectMatchingPlayers}
            onAdd={() => {}}
            onRemove={() => {}}
          />
        )
      ) : null}

      <PlayerFormDialog
        key={tournamentId}
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
        clubs={clubs}
        initial={editing}
        submitting={updateMut.isPending}
        onSubmit={(values) => {
          if (editing) updateMut.mutate({ id: editing.id, patch: values });
        }}
      />

      <CheckInScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        isValidating={checkIn.isValidatingScan}
        isSubmitting={checkIn.isCheckingIn}
        onScan={checkIn.scanPass}
        onConfirm={async (registrationId) => {
          const outcome = await checkIn.checkInPlayer(registrationId, "qr");
          if (outcome.kind !== "error") onCheckInChanged?.();
          return outcome;
        }}
      />

      {canSelect ? (
        <>
          {readOnly ? (
            <CheckInBulkBar
              plan={checkIn.bulkPlan}
              isBusy={checkIn.isBulkCheckingIn}
              onCheckIn={() => setBulkDialogOpen(true)}
              onClear={checkIn.clearSelection}
            />
          ) : null}
          <CheckInBulkDialog
            open={bulkDialogOpen || checkIn.bulkResults !== null}
            onOpenChange={(open) => {
              setBulkDialogOpen(open);
              if (!open) checkIn.clearBulkResults();
            }}
            plan={checkIn.bulkPlan}
            results={checkIn.bulkResults}
            isSubmitting={checkIn.isBulkCheckingIn}
            onConfirm={async () => {
              const summary = await checkIn.runBulkCheckIn();
              if (summary.checkedIn > 0) {
                onCheckInChanged?.();
                clearPlayerSelection();
              }
            }}
          />
        </>
      ) : null}

      <ConfirmDialog
        open={withdrawTarget !== null}
        onOpenChange={(o) => {
          if (!o) closeWithdraw();
        }}
        title={withdrawTarget ? `Withdraw ${withdrawTarget.player.name}?` : "Withdraw player"}
        description={
          withdrawTarget
            ? withdrawCorrection
              ? correctionMessage(withdrawCorrection.correction, withdrawCorrection.round)
              : `Withdraw "${withdrawTarget.player.name}" from future rounds? They won't be paired again, but all their games, results and their opponents' points are kept. This is not a deletion and can be undone.`
            : ""
        }
        confirmLabel={withdrawCorrection ? "Withdraw anyway" : "Withdraw"}
        busy={withdrawMut.isPending}
        closeOnConfirm={false}
        onConfirm={() => {
          if (withdrawTarget) {
            withdrawMut.mutate({ id: withdrawTarget.id, acknowledge: withdrawCorrection !== null });
          }
        }}
      />
    </div>
  );
}
