// Event-level player management workspace.
//
// Architecture: this component owns NO player behaviour. It is a contextual
// "which section am I managing?" layer on top of the canonical tournament
// player implementation:
//   - roster + player actions  → <TournamentPlayersPanel>  (edit / archive /
//     delete / remove-from-tournament, search, configured columns)
//   - check-in                 → <CheckInPanel> + useTournamentCheckIn
//   - adding players           → <AddPlayerMenu> + the same dialogs the
//     tournament Players tab uses (new player, from club, bulk import)
//   - authorization            → the existing org-scoped server functions

// Check-in and enrollment stay strictly per tournament: switching section
// switches every query key, so Blitz and Rapid keep independent state.

import { useEffect, useMemo, useState } from "react";
import { toastError } from "@/lib/errors/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { QrCode } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PanelError, PanelTableSkeleton } from "@/components/common/PanelStates";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { TournamentPlayersPanel } from "@/components/tournaments/TournamentPlayersPanel";
import { EnrollmentDialog } from "@/components/tournaments/EnrollmentDialog";
import { AddPlayerMenu } from "@/components/tournaments/AddPlayerMenu";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { ImportPlayersDialog } from "@/components/tournaments/ImportPlayersDialog";
import { CheckInPanel } from "@/components/checkin/CheckInPanel";
import { addEventLevelPlayers } from "@/services/events/eventPlayerPool.functions";
import {
  bulkCreatePlayers,
  createPlayer,
  createPlayerForTournament,
  type Player,
} from "@/services/player/players.functions";
import { listClubOptions, type ClubOption } from "@/services/club/clubs.functions";
import type { PlayerInput, PlayerImportRow } from "@/services/player/players.schema";
import { getRoundEligibility } from "@/services/round/rounds.functions";
import {
  enrollPlayers,
  listEnrollments,
  unenrollPlayer,
  type EnrolledPlayer,
} from "@/services/tournament/enrollment.functions";
import type { EnrollmentSourceKind } from "@/services/club/clubs.types";
import {
  resolveSelectedSection,
  sectionPlayersLabel,
  type SelectableSection,
} from "@/lib/events/section-selection";
import { EventParticipantsPanel } from "@/components/events/EventParticipantsPanel";
import { EventAllPlayersPanel } from "@/components/events/EventAllPlayersPanel";
import { EventPlayersEmpty } from "@/components/events/EventPlayersEmpty";

interface Props {
  eventId: string;
  sections: SelectableSection[];
  onCreateSection?: () => void;
  /** Silently creates the event's first tournament so players can be added at once. */
  onQuickCreateSection?: () => Promise<unknown>;
}

type AddAction = "player" | "club" | "import" | "existing";

export function EventPlayerWorkspace({
  eventId,
  sections,
  onCreateSection,
  onQuickCreateSection,
}: Props) {
  const qc = useQueryClient();
  const listE = useServerFn(listEnrollments);
  const unenroll = useServerFn(unenrollPlayer);
  const enroll = useServerFn(enrollPlayers);
  const bulkCreate = useServerFn(bulkCreatePlayers);
  const createOne = useServerFn(createPlayerForTournament);
  const createBare = useServerFn(createPlayer);
  const addToEvent = useServerFn(addEventLevelPlayers);
  const eligibilityFn = useServerFn(getRoundEligibility);
  const clubsFn = useServerFn(listClubOptions);

  const [requestedId, setRequestedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(true);
  const [openEnroll, setOpenEnroll] = useState(false);
  const [showCheckIn, setShowCheckIn] = useState(false);
  const [openAddPlayer, setOpenAddPlayer] = useState(false);
  const [openImport, setOpenImport] = useState(false);
  const [enrollSource, setEnrollSource] = useState<EnrollmentSourceKind>("all");
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; name: string } | null>(null);
  // Add action requested on an empty event; replayed once its first
  // tournament exists, landing on All players.
  const [pendingAction, setPendingAction] = useState<AddAction | null>(null);
  const [creatingSection, setCreatingSection] = useState(false);

  const selected = useMemo(
    () => resolveSelectedSection(sections, requestedId),
    [sections, requestedId],
  );
  // Section the player actions add into: the one being viewed, or the one the
  // organizer picks while the All players view is open. Roster and check-in
  // state stay keyed per tournament, never per event.
  const tournamentId = selected?.id;
  // All players adds to the event only (unassigned, no tournament); a section
  // tab adds into that tournament only.
  const targetIds = useMemo(
    () => (showAll ? [] : selected ? [selected.id] : []),
    [showAll, selected],
  );
  const targetName = showAll
    ? "this event"
    : (sections.find((s) => s.id === tournamentId)?.name ?? "this section");
  const addIdsToTargets = async (ids: string[]) => {
    if (showAll) {
      await addToEvent({ data: { event_id: eventId, player_ids: ids } });
      return;
    }
    for (const id of targetIds) {
      await enroll({ data: { tournament_id: id, player_ids: ids } });
    }
  };

  const runAction = (kind: AddAction) => {
    if (kind === "player") setOpenAddPlayer(true);
    else if (kind === "import") setOpenImport(true);
    else {
      setEnrollSource(kind === "club" ? "club" : "all");
      setOpenEnroll(true);
    }
  };

  useEffect(() => {
    if (pendingAction && sections.length > 0) {
      setShowAll(true);
      runAction(pendingAction);
      setPendingAction(null);
    }
  }, [pendingAction, sections.length]);

  const requestFromEmpty = (kind: AddAction) => {
    if (!onQuickCreateSection || creatingSection) return;
    setCreatingSection(true);
    onQuickCreateSection()
      .then(() => setPendingAction(kind))
      .catch((e: unknown) => toastError(e, "We couldn't prepare this event for players."))
      .finally(() => setCreatingSection(false));
  };

  const eQuery = useQuery({
    queryKey: ["tournament-enrollments", tournamentId],
    queryFn: () => listE({ data: { tournament_id: tournamentId! } }),
    enabled: Boolean(tournamentId),
    placeholderData: (previous) => previous,
  });
  const enrollments = useMemo<EnrolledPlayer[]>(() => eQuery.data ?? [], [eQuery.data]);

  // Same authoritative source the Tournament → Players tab uses; never
  // inferred from registration, payment or event membership.
  const eligibilityQuery = useQuery({
    queryKey: ["round-eligibility", tournamentId],
    queryFn: () => eligibilityFn({ data: { tournament_id: tournamentId! } }),
    enabled: Boolean(tournamentId),
  });
  const usesCheckIn = eligibilityQuery.data?.uses_check_in ?? false;
  const checkedInIds = useMemo(
    () => new Set(eligibilityQuery.data?.eligible_player_ids ?? []),
    [eligibilityQuery.data],
  );

  const clubsQuery = useQuery({
    queryKey: ["clubs"],
    queryFn: () => clubsFn({ data: undefined }),
  });
  const clubs: ClubOption[] = clubsQuery.data ?? [];

  const refreshRoster = () => {
    for (const id of new Set([tournamentId, ...targetIds])) {
      void qc.invalidateQueries({ queryKey: ["tournament-enrollments", id] });
      void qc.invalidateQueries({ queryKey: ["round-eligibility", id] });
      void qc.invalidateQueries({ queryKey: ["event-section-stats", id] });
    }
    void qc.invalidateQueries({ queryKey: ["event-sections"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
    void qc.invalidateQueries({ queryKey: ["event-player-pool", eventId] });
  };

  const unenrollMut = useMutation({
    mutationFn: (id: string) => unenroll({ data: { id } }),
    onSuccess: () => {
      refreshRoster();
      toast.success("Player removed from this section");
    },
    onError: (e) => toastError(e, "We couldn't remove this player. Please try again."),
  });

  // Single-player add: the same one round trip the tournament Players tab uses,
  // so the event never grows its own registration path.
  const addPlayerMut = useMutation({
    mutationFn: async (values: PlayerInput) => {
      if (showAll) {
        const player = await createBare({ data: values });
        await addToEvent({ data: { event_id: eventId, player_ids: [player.id] } });
        return player;
      }
      const [first] = targetIds;
      return createOne({ data: { tournament_id: first, player: values } });
    },
    onSuccess: (player: Player) => {
      refreshRoster();
      void qc.invalidateQueries({ queryKey: ["players"] });
      toast.success(`${player.name} added to ${targetName}`);
      setOpenAddPlayer(false);
    },
    onError: (e) => toastError(e, "We couldn't add this player. Please try again."),
  });

  // Reuses the canonical tournament enrollment mutation — no event-level
  // registration path is introduced here.
  const enrollMut = useMutation({
    mutationFn: async (ids: string[]) => {
      await addIdsToTargets(ids);
      return ids.length;
    },
    onSuccess: (n) => {
      refreshRoster();
      setOpenEnroll(false);
      toast.success(`Added ${n} player(s) to ${targetName}`);
    },
    onError: (e) => toastError(e, "We couldn't add these players. Please try again."),
  });

  // Bulk import: create the player records, then enroll them into the same
  // section, exactly like the tournament Players tab.
  const importMut = useMutation({
    mutationFn: async (rows: PlayerImportRow[]) => {
      const created = await bulkCreate({ data: { rows } });
      if (created.ids.length > 0) {
        await addIdsToTargets(created.ids);
      }
      return created;
    },
    onSuccess: (r) => {
      refreshRoster();
      void qc.invalidateQueries({ queryKey: ["players"] });
      setOpenImport(false);
      toast.success(`Imported and enrolled ${r.ids.length} player(s) in ${targetName}`);
    },
    onError: (e) => toastError(e, "We couldn't import that file. Please check it and try again."),
  });

  const enrolledIds = useMemo(() => new Set(enrollments.map((e) => e.player_id)), [enrollments]);
  const existingNames = useMemo(
    () => new Set(enrollments.map((e) => e.player.name.trim().toLowerCase())),
    [enrollments],
  );

  // An event does not need a tournament to collect registrations: while it
  // has zero sections, players arrive as event-level registrations and are
  // listed directly. No tournament is created or required.
  if (sections.length === 0 || !selected) {
    return (
      <EventParticipantsPanel
        eventId={eventId}
        onCreateSection={onCreateSection}
        onAddAction={onQuickCreateSection ? requestFromEmpty : undefined}
      />
    );
  }

  const count = eQuery.data ? enrollments.length : selected.player_count;

  // One add-player control for this workspace. The section header pill and the
  // empty states render this very same element, so an empty event always offers
  // the identical split button and the identical menu — never a substitute.
  const addPlayerMenu = (
    <AddPlayerMenu
      onAddPlayer={() => runAction("player")}
      onAddFromClub={() => runAction("club")}
      onImportPlayers={() => runAction("import")}
      onAddExisting={() => runAction("existing")}
    />
  );

  return (
    <div className="event-players-reference space-y-5">
      <div className="ep-head grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          <h2 className="text-2xl font-medium tracking-normal">Players</h2>
          <p className="text-text-secondary mt-1 type-footnote">
            Manage players across this event’s tournaments.
          </p>
        </div>
        <div className="flex flex-nowrap items-center gap-2">
          {showAll ? (
            <Select
              value="all"
              onValueChange={(id) => {
                if (id !== "all") {
                  setRequestedId(id);
                  setShowAll(false);
                }
              }}
            >
              <SelectTrigger
                className="h-11 w-auto shrink-0 rounded-full bg-surface-0 px-3 sm:px-4"
                aria-label="Open tournament roster"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All players</SelectItem>
                {sections.map((section) => (
                  <SelectItem key={section.id} value={section.id}>
                    {section.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Button
            variant="outline"
            className="border-hairline bg-surface-0 min-h-11 min-w-0 shrink-0 rounded-full px-3 sm:px-4 type-footnote"
            aria-label={showCheckIn ? "Hide check-in" : "Check-in"}
            onClick={() => setShowCheckIn((v) => !v)}
          >
            <QrCode aria-hidden="true" />
            <span className="hidden min-[430px]:inline">
              {showCheckIn ? "Hide check-in" : "Check-in"}
            </span>
          </Button>

          {addPlayerMenu}
        </div>
      </div>

      {showCheckIn ? (
        <div className="border-hairline bg-surface-0 rounded-xl border p-3">
          <CheckInPanel key={selected.id} tournamentId={selected.id} />
        </div>
      ) : null}

      {/* One line: the section pills on the left, “Add player” at the right
          end, exactly like the tournament Players tab. */}
      {!showAll ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div
            role="group"
            aria-label="Event sections"
            className="mobile-scroller min-w-0 flex-1 rounded-full"
          >
            <Button
              aria-pressed={showAll}
              size="sm"
              variant={showAll ? "secondary" : "outline"}
              className={
                showAll
                  ? "min-h-11 rounded-full bg-foreground px-5 text-background type-footnote"
                  : "min-h-11 rounded-full border-hairline bg-surface-0 px-5 text-text-secondary type-footnote"
              }
              onClick={() => {
                setShowAll(true);
              }}
            >
              All players
            </Button>
            {sections.map((section) => {
              const active = !showAll && section.id === selected.id;
              return (
                <Button
                  key={section.id}
                  aria-pressed={active}
                  aria-current={active ? "true" : undefined}
                  size="sm"
                  variant={active ? "secondary" : "outline"}
                  className={
                    active
                      ? "min-h-11 rounded-full bg-foreground px-5 text-background type-footnote"
                      : "min-h-11 rounded-full border-hairline bg-surface-0 px-5 text-text-secondary type-footnote"
                  }
                  onClick={() => {
                    setShowAll(false);
                    setRequestedId(section.id);
                  }}
                >
                  {section.name}
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}

      {showAll ? (
        <EventAllPlayersPanel
          eventId={eventId}
          sections={sections}
          onAddPlayer={() => setOpenAddPlayer(true)}
          addPlayerAction={addPlayerMenu}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-text-secondary type-footnote">
              Currently managing{" "}
              <span className="text-foreground font-medium">
                {sectionPlayersLabel(selected.name, count)}
              </span>
            </p>
            {usesCheckIn ? (
              <Badge variant="secondary" className="bg-bg-warning text-text-warning rounded-full">
                {checkedInIds.size} checked in
              </Badge>
            ) : null}
          </div>

          {eQuery.isLoading && !eQuery.data ? (
            <PanelTableSkeleton rows={5} columns={4} label="Loading players" />
          ) : eQuery.error ? (
            <PanelError
              message={
                eQuery.error instanceof Error ? eQuery.error.message : "Failed to load players"
              }
            />
          ) : enrollments.length === 0 ? (
            <EventPlayersEmpty
              action={addPlayerMenu}
              onAddPlayer={() => setOpenAddPlayer(true)}
              title={sectionPlayersLabel(selected.name, 0)}
              description="No players registered in this tournament yet. Use “Add player” above, or the tournament’s public registration flow."
            />
          ) : (
            <TournamentPlayersPanel
              key={selected.id}
              tournamentId={selected.id}
              enrollments={enrollments}
              onRemove={(enrollmentId, playerName) => {
                setPendingRemoval({ id: enrollmentId, name: playerName });
              }}
              onRosterChanged={refreshRoster}
            />
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingRemoval !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRemoval(null);
        }}
        title="Remove from this section"
        description={
          pendingRemoval
            ? `Remove ${pendingRemoval.name} from “${selected.name}”? They will stay enrolled in any other section of this event.`
            : ""
        }
        confirmLabel="Remove from this section"
        busy={unenrollMut.isPending}
        onConfirm={() => {
          if (pendingRemoval) unenrollMut.mutate(pendingRemoval.id);
          setPendingRemoval(null);
        }}
      />

      <EnrollmentDialog
        open={openEnroll}
        onOpenChange={setOpenEnroll}
        tournamentId={tournamentId!}
        initialSource={enrollSource}
        enrolledIds={enrolledIds}
        submitting={enrollMut.isPending}
        onSubmit={(ids) => enrollMut.mutate(ids)}
      />

      <PlayerFormDialog
        open={openAddPlayer}
        onOpenChange={setOpenAddPlayer}
        clubs={clubs}
        submitting={addPlayerMut.isPending}
        onSubmit={(values) => addPlayerMut.mutate(values)}
      />

      <ImportPlayersDialog
        open={openImport}
        onOpenChange={setOpenImport}
        existingNames={existingNames}
        submitting={importMut.isPending}
        onConfirm={(rows) => importMut.mutate(rows)}
      />
    </div>
  );
}
