// Shared organizer tournament workspace. Rendered by the signed-in route and
// by the public /demo route (inside DemoQueryProvider) — one implementation.
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useWorkspaceMode } from "@/components/workspace/WorkspaceMode";
import { TabStatusFavicon } from "@/components/common/TabStatusFavicon";
import { getTournamentDisplayStatus } from "@/lib/tournaments/display-status";
import { toastError } from "@/lib/errors/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CenterPanel, CenterTabBar } from "@/components/registration/center/CenterShell";
import { CenterSection } from "@/components/registration/center/CenterSection";
import { PanelError } from "@/components/common/PanelStates";
import {
  TournamentPageSkeleton,
  TournamentPlayersSkeleton,
} from "@/components/tournaments/TournamentSkeletons";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { TournamentPermanentDeleteDialog } from "@/components/deletion/PermanentDeleteDialogs";
import { useIsMobile } from "@/hooks/use-mobile";
import { PublicVisibilityPill } from "@/components/common/PublicVisibilityPill";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import { SharePlayerLinkButton } from "@/components/online/SharePlayerLinkButton";
import { SharePublicPageButton } from "@/components/tournaments/SharePublicPageButton";
import { publicTournamentPath } from "@/lib/registration/public-link";
import { MobileTopBar } from "@/components/mobile/mobile-ui";
import { DetailInfoStrip } from "@/components/common/DetailInfoStrip";
import { TournamentDetailsPanel } from "@/components/tournaments/TournamentDetailsPanel";
import { TournamentHeader } from "@/components/classic/TournamentHeader";
import { useEditShareSlug } from "@/components/registration/useEditShareSlug";
import { AddPlayerMenu } from "@/components/tournaments/AddPlayerMenu";
import { AddFromClubDialog } from "@/components/tournaments/AddFromClubDialog";
import { ImportPlayersDialog } from "@/components/tournaments/ImportPlayersDialog";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { TournamentPlayersPanel } from "@/components/tournaments/TournamentPlayersPanel";
import { CheckInPanel } from "@/components/checkin/CheckInPanel";
import { LichessProvisioningCard } from "@/components/online/LichessProvisioningCard";
import { OnlineReadinessCard } from "@/components/online/OnlineReadinessCard";
import { ParticipantAccessCard } from "@/components/online/ParticipantAccessCard";

import { RoundsPanel } from "@/components/rounds/RoundsPanel";
import { StandingsPanel } from "@/components/standings/StandingsPanel";
import { AttachToEventDialog } from "@/components/tournaments/AttachToEventDialog";
import { attachTournament, detachTournament, getEvent } from "@/services/events/events.functions";

import {
  archiveTournament,
  getTournamentBySlug,
  restoreTournament,
  updateTournament,
  deleteTournament,
  type Tournament,
} from "@/services/tournament/tournaments.functions";
import { TournamentArchiveDialog } from "@/components/archive/ArchiveDialogs";
import {
  enrollPlayers,
  listEnrollments,
  unenrollPlayer,
  type EnrolledPlayer,
} from "@/services/tournament/enrollment.functions";
import { bulkCreatePlayers, createPlayerForTournament } from "@/services/player/players.functions";
import type { PlayerImportRow, PlayerInput } from "@/services/player/players.schema";
import { listClubOptions, type ClubOption } from "@/services/club/clubs.functions";
import { type TournamentInput } from "@/services/tournament/tournaments.schema";
import { useWorkspaceAccess } from "@/hooks/useWorkspaceAccess";
import {
  canManageStructure as canManageStructureFor,
  canManageTournament,
  tournamentPermissions,
  visibleTournamentTabs,
} from "@/services/academy/workspace-capabilities";
import { FeedbackFormPanel } from "@/components/feedback/FeedbackFormPanel";

const TOURNAMENT_TABS = ["players", "rounds", "standings", "details", "feedback"] as const;
type TournamentTab = (typeof TOURNAMENT_TABS)[number];

const TAB_LABELS: Record<TournamentTab, string> = {
  players: "Players",
  rounds: "Rounds",
  standings: "Results",
  feedback: "Feedback form",
  details: "Tournament details",
};

export function ClassicTournamentDashboard() {
  const { slug } = useParams({ strict: false }) as { slug: string };
  const { tournamentsPath, demo } = useWorkspaceMode();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { tab?: string };
  const qc = useQueryClient();
  const getT = useServerFn(getTournamentBySlug);
  const listE = useServerFn(listEnrollments);
  const enroll = useServerFn(enrollPlayers);
  const unenroll = useServerFn(unenrollPlayer);
  const update = useServerFn(updateTournament);
  const bulkCreate = useServerFn(bulkCreatePlayers);
  const create = useServerFn(createPlayerForTournament);
  const clubsFn = useServerFn(listClubOptions);
  const removeTournamentFn = useServerFn(deleteTournament);
  const archiveFn = useServerFn(archiveTournament);
  const restoreFn = useServerFn(restoreTournament);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  // Same canonical page for every role. Access only decides which controls
  // render; the server still authorizes every read and mutation.
  const { access } = useWorkspaceAccess();
  const canManage = canManageStructureFor(access) && canManageTournament(access, { slug });
  const permissions = tournamentPermissions(access, { slug });
  const canViewRoster = permissions === null || permissions.includes("players");
  const canCheckIn = permissions === null || permissions.includes("checkin");

  const requestedTab: TournamentTab = TOURNAMENT_TABS.includes(search.tab as TournamentTab)
    ? (search.tab as TournamentTab)
    : "players";

  const [openAddPlayer, setOpenAddPlayer] = useState(false);
  const [openImport, setOpenImport] = useState(false);
  const [openFromClub, setOpenFromClub] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{
    enrollmentId: string;
    playerName: string;
  } | null>(null);

  // Coming from the Tournaments list, the same row is already in the cache.
  // Using it as placeholder data lets the roster, event and eligibility reads
  // start immediately instead of waiting a full round trip for the tournament.
  // It is only a placeholder: the real read still runs and still wins, so a
  // stale or missing list cache changes nothing about correctness.
  // The list is cached per search + archive filter, so look across those keys.
  const cachedTournament = qc
    .getQueriesData<Tournament[]>({ queryKey: ["tournaments"] })
    .flatMap(([, rows]) => rows ?? [])
    .find((row) => row.slug === slug);

  const tQuery = useQuery({
    queryKey: ["tournament", slug],
    queryFn: () => getT({ data: { slug } }),
    ...(cachedTournament ? { placeholderData: cachedTournament } : {}),
  });
  const tournament = tQuery.data;
  // The workspace URL carries the slug, so follow a renamed link.
  const linkEditor = useEditShareSlug(
    tournament ? { kind: "tournament", id: tournament.id, slug: tournament.slug } : null,
    (next) => {
      void navigate({
        to: "/tournaments/$slug",
        params: { slug: next },
        search: search.tab ? { tab: search.tab } : {},
        replace: true,
      });
    },
  );
  const linkEdit = demo ? undefined : linkEditor;

  const eQuery = useQuery({
    queryKey: ["tournament-enrollments", tournament?.id],
    queryFn: () => listE({ data: { tournament_id: tournament!.id } }),
    enabled: !!tournament && canViewRoster,
  });
  const enrollments: EnrolledPlayer[] = useMemo(() => eQuery.data ?? [], [eQuery.data]);

  // Event grouping is display context only; the tournament works either way.
  const getEventFn = useServerFn(getEvent);
  const attachFn = useServerFn(attachTournament);
  const detachFn = useServerFn(detachTournament);
  const eventQuery = useQuery({
    queryKey: ["event", tournament?.event_id],
    queryFn: () => getEventFn({ data: { id: tournament!.event_id! } }),
    enabled: !!tournament?.event_id,
  });
  const attachMut = useMutation({
    mutationFn: (event_id: string) =>
      attachFn({ data: { event_id, tournament_id: tournament!.id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tournament", slug] });
      qc.invalidateQueries({ queryKey: ["tournaments"] });
      qc.invalidateQueries({ queryKey: ["events"] });
      setAttachOpen(false);
      toast.success("Attached to event");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });
  const detachMut = useMutation({
    mutationFn: () => detachFn({ data: { tournament_id: tournament!.id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tournament", slug] });
      qc.invalidateQueries({ queryKey: ["tournaments"] });
      qc.invalidateQueries({ queryKey: ["events"] });
      toast.success("Detached from event");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  // Archive / restore keep the tournament, its slug and every child record.
  // The organizer stays on this page; only the refreshed data changes.
  const refreshTournament = () => {
    qc.invalidateQueries({ queryKey: ["tournament", slug] });
    qc.invalidateQueries({ queryKey: ["tournaments"] });
    qc.invalidateQueries({ queryKey: ["events"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const archiveMut = useMutation({
    mutationFn: () => archiveFn({ data: { id: tournament!.id } }),
    onSuccess: () => {
      refreshTournament();
      setArchiveOpen(false);
      toast.success("Tournament archived");
    },
    onError: (e) => toastError(e, "We couldn't archive this tournament. Please try again."),
  });

  const restoreMut = useMutation({
    mutationFn: () => restoreFn({ data: { id: tournament!.id } }),
    onSuccess: () => {
      refreshTournament();
      toast.success("Tournament restored");
    },
    onError: (e) => toastError(e, "We couldn't restore this tournament. Please try again."),
  });

  const existingNames = useMemo(
    () => new Set(enrollments.map((e) => e.player.name.trim().toLowerCase())),
    [enrollments],
  );

  const enrolledPlayerIds = useMemo(
    () => new Set(enrollments.map((e) => e.player_id)),
    [enrollments],
  );
  const registrationNumbers = useMemo(
    () => new Map(enrollments.map((e) => [e.player_id, e.registration_number] as const)),
    [enrollments],
  );

  const clubsQuery = useQuery({
    queryKey: ["clubs"],
    queryFn: () => clubsFn({ data: undefined }),
  });
  const clubs: ClubOption[] = clubsQuery.data ?? [];

  // Permissions are per tournament and resolved live on the server; `null` here
  // means staff (unrestricted) rather than "no access".
  const visibleTabs: TournamentTab[] = [
    ...visibleTournamentTabs(["players", "rounds", "standings"] as const, permissions),
    ...(canManage ? (["details"] as const) : []),
    ...(canManage && !tournament?.event_id ? (["feedback"] as const) : []),
  ];
  const fallbackTab: TournamentTab = visibleTabs[0] ?? "players";
  const tab: TournamentTab = visibleTabs.includes(requestedTab) ? requestedTab : fallbackTab;
  // `players` is a read permission in the existing model — roster editing stays
  // with owners and admins.
  const canManageRoster = canManage;

  // Paid tournaments badge the Payments queue everywhere; free ones keep Registrations.

  const invalidateT = () => {
    qc.invalidateQueries({ queryKey: ["tournament", slug] });
    qc.invalidateQueries({ queryKey: ["tournaments"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const invalidateE = () => {
    qc.invalidateQueries({ queryKey: ["tournament-enrollments", tournament?.id] });
    // Roster changes move the distinct-player count on the dashboard.
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const updateMut = useMutation({
    mutationFn: (patch: Partial<TournamentInput> & { status?: Tournament["status"] }) =>
      update({ data: { id: tournament!.id, patch } }),
    onSuccess: () => {
      invalidateT();
      // Player display configuration drives every player table.
      qc.invalidateQueries({ queryKey: ["tournament-player-fields"] });
      toast.success("Tournament updated");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const removeTournamentMut = useMutation({
    mutationFn: (confirmation: string) =>
      removeTournamentFn({ data: { id: tournament!.id, confirmation } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tournaments"] });
      qc.invalidateQueries({ queryKey: ["events"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setDeleteOpen(false);
      toast.success("Tournament deleted");
      void navigate({ to: tournamentsPath });
    },
    // Stays open on failure so the reason is readable where the action started.
    onError: (e) => toastError(e, "We couldn't delete this tournament. Please try again."),
  });

  // Single-player add: one server round trip that creates the player and puts
  // them on this roster. Only the roster (and the org player list, which is not
  // mounted here) depends on the result — the tournament record itself does not
  // change, so it is not refetched.
  const addPlayerMut = useMutation({
    mutationFn: (values: PlayerInput) =>
      create({ data: { tournament_id: tournament!.id, player: values } }),
    onSuccess: (player) => {
      invalidateE();
      qc.invalidateQueries({ queryKey: ["players"] });
      toast.success(`${player.name} added to this tournament`);
      setOpenAddPlayer(false);
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const unenrollMut = useMutation({
    mutationFn: (id: string) => unenroll({ data: { id } }),
    onSuccess: () => {
      invalidateE();
      invalidateT();
      toast.success("Player removed");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  // Club enrollment reuses the canonical bulk enroll server function; the club
  // itself is only a source of ids, so no club membership is touched.
  const enrollFromClubMut = useMutation({
    mutationFn: (player_ids: string[]) =>
      enroll({ data: { tournament_id: tournament!.id, player_ids } }),
    onSuccess: (r) => {
      invalidateE();
      invalidateT();
      toast.success(`Added ${r.inserted} player(s) from the club`);
      setOpenFromClub(false);
    },
    onError: (e) => toastError(e, "We couldn't add those players. Please try again."),
  });

  const importMut = useMutation({
    mutationFn: async (rows: PlayerImportRow[]) => {
      if (rows.length === 0) throw new Error("No rows to import");
      const created = await bulkCreate({ data: { rows } });
      if (created.ids.length > 0) {
        await enroll({ data: { tournament_id: tournament!.id, player_ids: created.ids } });
      }
      return created;
    },
    onSuccess: (r) => {
      invalidateE();
      invalidateT();
      qc.invalidateQueries({ queryKey: ["players"] });
      toast.success(`Imported and enrolled ${r.ids.length} player(s)`);
      setOpenImport(false);
    },
    onError: (e) => toastError(e, "We couldn't import that file. Please check it and try again."),
  });

  if (tQuery.isLoading) {
    return (
      <div className="reg-center space-y-4">
        <TournamentPageSkeleton />
      </div>
    );
  }
  if (tQuery.error || !tournament) {
    return (
      <div className="reg-center space-y-4">
        <PanelError
          message={tQuery.error instanceof Error ? tQuery.error.message : "Tournament not found."}
          action={
            <Button variant="outline" size="sm" className="press h-8 px-3 type-footnote" asChild>
              <Link to={tournamentsPath}>Back to tournaments</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const mobilePairing =
    tournament.pairing_system === "dutch_swiss"
      ? "Swiss"
      : tournament.pairing_system === "round_robin"
        ? "Round robin"
        : "Manual pairing";

  return (
    <div className="reg-center space-y-4">
      {isMobile ? (
        <div className="space-y-4">
          <MobileTopBar
            leading={
              <Link
                to={tournamentsPath}
                className="inline-flex min-h-11 items-center gap-0.5 pl-1 text-[0.9375rem] text-text-accent"
              >
                <ChevronLeft className="size-5" aria-hidden />
                Tournaments
              </Link>
            }
          />
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-1">
            <div className="min-w-0">
              <h1 className="text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">
                {tournament.name}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-[0.8125rem] text-text-secondary">
                <TournamentStatusBadge tournament={tournament} />
                <TabStatusFavicon status={getTournamentDisplayStatus(tournament)} />
                <PublicVisibilityPill
                  isPublic={tournament.is_public}
                  pending={updateMut.isPending}
                  {...(canManage
                    ? {
                        onToggle: (next: boolean) => {
                          void updateMut.mutateAsync({ is_public: next }).catch(() => undefined);
                        },
                      }
                    : {})}
                />
              </p>
            </div>
            {canManage ? (
              <div className="shrink-0 justify-self-end">
                <SharePublicPageButton
                  publicPath={publicTournamentPath(tournament.slug)}
                  entity="tournament"
                  isPublic={tournament.is_public}
                  onChange={(is_public) => updateMut.mutateAsync({ is_public })}
                  pending={updateMut.isPending}
                  linkEdit={linkEdit}
                />
              </div>
            ) : null}
          </div>
          <DetailInfoStrip
            startDate={tournament.start_date ?? eventQuery.data?.start_date ?? null}
            endDate={tournament.end_date ?? eventQuery.data?.end_date ?? null}
            venue={tournament.venue ?? eventQuery.data?.venue ?? null}
            location={eventQuery.data?.city ?? null}
            venueInherited={!tournament.venue && Boolean(eventQuery.data?.venue)}
            dateInherited={!tournament.start_date && Boolean(eventQuery.data?.start_date)}
            playerCount={enrollments.length}
            fieldLabel={mobilePairing}
            currentRound={tournament.current_round}
            totalRounds={tournament.num_rounds}
          />
        </div>
      ) : null}

      <div className={isMobile ? "hidden" : undefined}>
        <TournamentHeader
          event={eventQuery.data ?? null}
          canManageStructure={canManage}
          {...(canManage
            ? {
                onAttachToEvent: () => setAttachOpen(true),
                onDetachFromEvent: () => detachMut.mutate(),
                onSetPublic: (is_public: boolean) => updateMut.mutateAsync({ is_public }),
              }
            : {})}
          eventActionPending={attachMut.isPending || detachMut.isPending}
          tournament={tournament}
          playerCount={enrollments.length}
          publicPending={updateMut.isPending}
          linkEdit={canManage ? linkEdit : undefined}
        />
      </div>

      {/* Online Tournaments, Phase 3: organizer-only, and self-hiding for the
          offline tournaments that make up the existing product. */}
      {tournament.mode === "online" ? (
        <>
          <LichessProvisioningCard tournamentId={tournament.id} canManage={canManage} />
          {/* Phase 5: the player's lobby, and the organizer's readiness view. */}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" asChild>
              <Link to="/tournaments/$slug/lobby" params={{ slug }}>
                Open online lobby
              </Link>
            </Button>
            {canManage ? <SharePlayerLinkButton slug={slug} /> : null}
          </div>
          <OnlineReadinessCard tournamentId={tournament.id} />
          {/* Phase 5: participant ACCESS (authenticated accounts), not roster. */}
          <ParticipantAccessCard tournamentId={tournament.id} canManage={canManage} />
        </>
      ) : null}

      <AttachToEventDialog
        open={attachOpen}
        onOpenChange={setAttachOpen}
        submitting={attachMut.isPending}
        onConfirm={(id) => attachMut.mutate(id)}
      />

      {/* Pill tabs match the event workspace (Tournaments/Players/Reports). */}
      <CenterTabBar<TournamentTab>
        label="Tournament sections"
        variant="pill"
        value={tab}
        tabs={visibleTabs.map((value) => ({
          value,
          label: TAB_LABELS[value],
          ...(value === "players" && enrollments.length > 0 ? { count: enrollments.length } : {}),
        }))}

        onChange={(next) =>
          void navigate({
            to: ".",
            search: { tab: next },
            viewTransition: false,
            resetScroll: false,
          })
        }
      />

      <CenterPanel className="max-sm:rounded-none max-sm:bg-transparent max-sm:px-0 max-sm:py-0 max-sm:shadow-none">
        {/* Keyed so switching tabs restarts (and interrupts) the entrance. */}
        <div key={tab} className="panel-enter">
          {tab === "players" ? (
            <CenterSection
              title="Players"
              actions={
                canManageRoster ? (
                  <AddPlayerMenu
                    onAddPlayer={() => setOpenAddPlayer(true)}
                    onAddFromClub={() => setOpenFromClub(true)}
                    onImportPlayers={() => setOpenImport(true)}
                  />
                ) : null
              }
            >
              {!canViewRoster && canCheckIn ? (
                <CheckInPanel
                  tournamentId={tournament.id}
                  tournamentName={tournament.name}
                  round={tournament.current_round}
                  date={tournament.start_date}
                  tournamentStatus={tournament.status}
                />
              ) : eQuery.isLoading ? (
                <TournamentPlayersSkeleton />
              ) : eQuery.error ? (
                <PanelError
                  message="Couldn't load the club. Please try again."
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={eQuery.isFetching}
                      onClick={() => void eQuery.refetch()}
                    >
                      Retry
                    </Button>
                  }
                />
              ) : (
                <TournamentPlayersPanel
                  tournamentId={tournament.id}
                  enrollments={enrollments}
                  onRemove={(enrollmentId, playerName) =>
                    setRemoveTarget({ enrollmentId, playerName })
                  }
                  onRosterChanged={() => {
                    invalidateE();
                    invalidateT();
                  }}
                  readOnly={!canManageRoster}
                  canEditPlayers={canViewRoster}
                  checkInEnabled={canCheckIn}
                  tournamentStatus={tournament.status}
                  {...(canManageRoster
                    ? {
                        onAddPlayer: () => setOpenAddPlayer(true),
                        onImportPlayers: () => setOpenImport(true),
                      }
                    : {})}
                />
              )}
            </CenterSection>
          ) : null}

          {tab === "feedback" && canManage ? (
            <FeedbackFormPanel
              target={{ tournament_id: tournament.id }}
              slug={tournament.slug}
              eligibility={{ tournamentStatus: tournament.status }}
            />
          ) : null}

          {tab === "details" && canManage ? (
            <TournamentDetailsPanel
              tournament={tournament}
              onCancel={() => void navigate({ to: ".", search: { tab: "players" } })}
              onArchive={() => setArchiveOpen(true)}
              onRestore={() => restoreMut.mutate()}
              onDelete={() => setDeleteOpen(true)}
              lifecycleBusy={
                archiveMut.isPending || restoreMut.isPending || removeTournamentMut.isPending
              }
            />
          ) : null}

          {tab === "rounds" ? (
            <RoundsPanel tournament={tournament} enrollments={enrollments} />
          ) : null}

          {tab === "standings" ? (
            <StandingsPanel
              tournamentId={tournament.id}
              numRounds={tournament.num_rounds}
              currentRound={tournament.current_round}
            />
          ) : null}
        </div>
      </CenterPanel>

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(o) => {
          if (!o) setRemoveTarget(null);
        }}
        title="Remove player from tournament"
        description={removeTarget ? `Remove ${removeTarget.playerName} from this tournament?` : ""}
        confirmLabel="Remove"
        tone="destructive"
        busy={unenrollMut.isPending}
        onConfirm={() => {
          if (removeTarget) unenrollMut.mutate(removeTarget.enrollmentId);
        }}
      />

      <PlayerFormDialog
        open={openAddPlayer}
        onOpenChange={setOpenAddPlayer}
        clubs={clubs}
        submitting={addPlayerMut.isPending}
        onSubmit={(values) => addPlayerMut.mutate(values)}
      />

      <AddFromClubDialog
        open={openFromClub}
        onOpenChange={setOpenFromClub}
        enrolledIds={enrolledPlayerIds}
        registrationNumbers={registrationNumbers}
        submitting={enrollFromClubMut.isPending}
        onConfirm={(ids) => enrollFromClubMut.mutate(ids)}
      />

      <ImportPlayersDialog
        open={openImport}
        onOpenChange={setOpenImport}
        existingNames={existingNames}
        submitting={importMut.isPending}
        onConfirm={(rows) => importMut.mutate(rows)}
      />

      <TournamentArchiveDialog
        target={archiveOpen ? { id: tournament.id, name: tournament.name } : null}
        busy={archiveMut.isPending}
        onCancel={() => setArchiveOpen(false)}
        onConfirm={() => archiveMut.mutate()}
      />

      <TournamentPermanentDeleteDialog
        target={deleteOpen ? { id: tournament.id, name: tournament.name } : null}
        onCancel={() => setDeleteOpen(false)}
        busy={removeTournamentMut.isPending}
        onConfirm={(confirmation) => removeTournamentMut.mutate(confirmation)}
      />
    </div>
  );
}
