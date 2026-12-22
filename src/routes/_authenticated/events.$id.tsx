import { useMemo, useState } from "react";
import { TabStatusFavicon } from "@/components/common/TabStatusFavicon";
import { toastError } from "@/lib/errors/toast";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ClassicEventDetailPage } from "@/components/classic/EventDetailPage";
import { useArtworkThemesEnabled } from "@/lib/features/artwork-themes";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileBackButton } from "@/components/mobile/mobile-ui";
import { EventPermanentDeleteDialog } from "@/components/deletion/PermanentDeleteDialogs";
import { EventArchiveDialog } from "@/components/archive/ArchiveDialogs";
import { LegacyEventRestoreDialog } from "@/components/events/LegacyEventRestoreDialog";
import { isLegacyArchivedEvent, type LegacyEventRestoreStatus } from "@/lib/archive/filter";
import { PanelError } from "@/components/common/PanelStates";
import {
  CardListSkeleton,
  DetailHeaderSkeleton,
  StatsSkeleton,
  TabBarSkeleton,
} from "@/components/common/Skeletons";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DetailInfoStrip } from "@/components/common/DetailInfoStrip";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { CenterTabBar } from "@/components/registration/center/CenterShell";
import { EventRegistrationLinkActions } from "@/components/events/EventRegistrationLinkActions";
import { PublicVisibilityPill } from "@/components/common/PublicVisibilityPill";
import { EventPlayerWorkspace } from "@/components/events/EventPlayerWorkspace";
import { EventDetailsPanel } from "@/components/events/EventDetailsPanel";
import { EventHomepageVisibilitySection } from "@/components/events/EventHomepageVisibilitySection";
import { EventHero } from "@/components/events/EventHero";
import { EventTournamentsPanel } from "@/components/events/EventTournamentsPanel";
import { TournamentForm } from "@/components/tournaments/TournamentForm";
import {
  archiveEvent,
  attachTournament,
  deleteEvent,
  detachTournament,
  getEvent,
  restoreEvent,
  listAttachableTournaments,
  listEventSections,
  updateEvent,
} from "@/services/events/events.functions";
import { resolvePublicEventDisplayStatus } from "@/services/events/event-helpers";
import type { EventStatus, EventSummary } from "@/services/events/events.types";
import { createTournament } from "@/services/tournament/tournaments.functions";
import type { TournamentInput } from "@/services/tournament/tournaments.schema";
import { useWorkspaceAccess } from "@/hooks/useWorkspaceAccess";
import {
  canManageStructure as canManageStructureFor,
  canManageEvent,
  tournamentPermissions,
} from "@/services/academy/workspace-capabilities";
import { FeedbackFormPanel } from "@/components/feedback/FeedbackFormPanel";

export const Route = createFileRoute("/_authenticated/events/$id")({
  // Warm the event and its sections before the page mounts (also on hover
  // preload), so the first card click renders real content inside the view
  // transition instead of the loading skeleton. Browser-only: SSR has no
  // session token. Failures fall through to the page's own error/retry state.
  loader: async ({ params, context }) => {
    if (typeof window === "undefined") return;
    const { id } = params;
    const qc = context.queryClient;
    const warm = Promise.all([
      qc
        .ensureQueryData({ queryKey: ["event", id], queryFn: () => getEvent({ data: { id } }) })
        .catch(() => undefined),
      qc
        .ensureQueryData({
          queryKey: ["event-sections", id],
          queryFn: () => listEventSections({ data: { id } }),
        })
        .catch(() => undefined),
    ]);
    // Coming from the Tournaments list the event row is already cached: don't
    // block navigation on the round trip (that is what dropped the card morph
    // into the pending skeleton). The page renders the cached row instantly,
    // exactly like tournament cards, and the real reads finish in background.
    if (qc.getQueryData(["event", id]) || findCachedEvent(qc, id)) return;
    await warm;
  },
  head: () => ({
    meta: [
      { title: "Event — ChessManager" },
      { name: "description", content: "Manage the sections of a multi-section chess event." },
      { property: "og:title", content: "Event — ChessManager" },
      {
        property: "og:description",
        content: "Manage the sections of a multi-section chess event.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: ["sections", "registration", "feedback", "details"].includes(String(search.tab))
      ? String(search.tab)
      : "sections",
  }),
  component: SwitchedEventDetailPage,
});

/** The Tournaments list caches EventSummary rows under ["events", ...]. */
function findCachedEvent(qc: QueryClient, id: string): EventSummary | undefined {
  return qc
    .getQueriesData<unknown>({ queryKey: ["events"] })
    .flatMap(([, rows]) => (Array.isArray(rows) ? (rows as EventSummary[]) : []))
    .find((row) => row && typeof row === "object" && row.id === id);
}

function SwitchedEventDetailPage() {
  const [on] = useArtworkThemesEnabled();
  return on ? <EventDetailPage /> : <ClassicEventDetailPage />;
}

function EventDetailPage() {
  const { id } = Route.useParams();
  const { tab } = Route.useSearch();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const eventFn = useServerFn(getEvent);
  const sectionsFn = useServerFn(listEventSections);
  const attachableFn = useServerFn(listAttachableTournaments);
  const attachFn = useServerFn(attachTournament);
  const detachFn = useServerFn(detachTournament);
  const removeEventFn = useServerFn(deleteEvent);
  const archiveEventFn = useServerFn(archiveEvent);
  const restoreEventFn = useServerFn(restoreEvent);
  const createFn = useServerFn(createTournament);
  const updateEventFn = useServerFn(updateEvent);

  const isMobile = useIsMobile();
  const [openCreate, setOpenCreate] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const eventQuery = useQuery({
    queryKey: ["event", id],
    queryFn: () => eventFn({ data: { id } }),
    placeholderData: () => findCachedEvent(qc, id),
  });
  const sectionsQuery = useQuery({
    queryKey: ["event-sections", id],
    queryFn: () => sectionsFn({ data: { id } }),
  });
  // Same canonical page for every role; access decides which controls render.
  const { access } = useWorkspaceAccess();
  const canManage = canManageStructureFor(access) && canManageEvent(access, id);

  const attachableQuery = useQuery({
    queryKey: ["attachable-tournaments"],
    queryFn: () => attachableFn({ data: undefined }),
    enabled: canManage,
  });

  const sections = useMemo(() => sectionsQuery.data ?? [], [sectionsQuery.data]);

  // An Arbiter sees the event's Players tab only when at least one tournament
  // they can reach inside this event grants the existing `players` permission.
  const canSeeEventPlayers =
    canManage ||
    sections.some((s) => tournamentPermissions(access, { id: s.id })?.includes("players"));

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["event-sections", id] });
    qc.invalidateQueries({ queryKey: ["event", id] });
    qc.invalidateQueries({ queryKey: ["attachable-tournaments"] });
    qc.invalidateQueries({ queryKey: ["tournaments"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const fail = (e: unknown) => toastError(e, "We couldn't save your changes. Please try again.");

  const attachMut = useMutation({
    mutationFn: (tournament_id: string) => attachFn({ data: { event_id: id, tournament_id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Tournament attached");
    },
    onError: fail,
  });
  const detachMut = useMutation({
    mutationFn: (tournament_id: string) => detachFn({ data: { tournament_id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Section detached (tournament kept intact)");
    },
    onError: fail,
  });
  // Deleting the event never deletes its tournaments: the server clears their
  // event link, so they reappear as standalone tournaments in the list.
  const removeEventMut = useMutation({
    mutationFn: (confirmation: string) => removeEventFn({ data: { id, confirmation } }),
    onSuccess: () => {
      setDeleteOpen(false);
      qc.invalidateQueries({ queryKey: ["events"] });
      qc.invalidateQueries({ queryKey: ["tournaments"] });
      qc.invalidateQueries({ queryKey: ["attachable-tournaments"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Event deleted. Its tournaments are now standalone.");
      void navigate({ to: "/workspace/tournaments" });
    },
    // Dialog stays open on refusal so the reason remains visible.
    onError: (e: unknown) => toastError(e, "We couldn't delete this event. Please try again."),
  });
  // Public visibility. The existing `status` column is the only visibility
  // storage this app has: `draft` keeps the public page offline, anything else
  // serves it (the `events_select_public` RLS policy). Turning the page public
  // therefore only lifts a draft to `published` and never overwrites a
  // lifecycle value the app set itself (running / completed / archived).
  const visibilityMut = useMutation({
    mutationFn: (isPublic: boolean) => {
      const current = qc.getQueryData<{ status: EventStatus }>(["event", id])?.status ?? ev?.status;
      const status: EventStatus = isPublic
        ? current && current !== "draft"
          ? (current as EventStatus)
          : "published"
        : "draft";
      return updateEventFn({ data: { id, patch: { status } } });
    },
    onSuccess: async (res, isPublic) => {
      // Write the fresh row straight into the cache so the pill flips at once,
      // then refetch the dependent lists.
      qc.setQueryData(["event", id], res);
      invalidate();
      await qc.refetchQueries({ queryKey: ["event", id] });
      toast.success(isPublic ? "Public page is live" : "Public page is offline");
    },
    onError: fail,
  });
  // Archive hides the event from the active list. Nothing is deleted: the same
  // row, slug, attached tournaments, registrations, payments and players stay.
  const archiveMut = useMutation({
    mutationFn: () => archiveEventFn({ data: { id } }),
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ["events"] });
      setArchiveOpen(false);
      toast.success("Event archived");
    },
    onError: fail,
  });
  const [legacyRestoreOpen, setLegacyRestoreOpen] = useState(false);
  const restoreMut = useMutation({
    mutationFn: (status?: LegacyEventRestoreStatus) => restoreEventFn({ data: { id, status } }),
    onSuccess: () => {
      setLegacyRestoreOpen(false);
      invalidate();
      qc.invalidateQueries({ queryKey: ["events"] });
      toast.success("Event restored");
    },
    onError: fail,
  });
  const createMut = useMutation({
    mutationFn: (values: TournamentInput) => createFn({ data: { ...values, event_id: id } }),
    onSuccess: () => {
      invalidate();
      setOpenCreate(false);
      toast.success("Section created");
    },
    onError: fail,
  });
  const ev = eventQuery.data;
  const tabStatus =
    ev && sectionsQuery.data ? resolvePublicEventDisplayStatus(ev.status, sections) : null;

  const tabFavicon = <TabStatusFavicon status={tabStatus} />;

  if (eventQuery.error) {
    return (
      <PanelError
        message="Couldn't load this event. Please try again."
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={eventQuery.isFetching}
            onClick={() => void eventQuery.refetch()}
          >
            Retry
          </Button>
        }
      />
    );
  }
  if (!ev) {
    return (
      <div className="space-y-5">
        <DetailHeaderSkeleton />
        <StatsSkeleton items={3} />
        <TabBarSkeleton tabs={4} />
        <CardListSkeleton count={3} label="Loading event" />
      </div>
    );
  }

  // The public/offline toggle lives inside the hero card, right after the
  // status pill, on every screen size.
  const visibilityPill = (
    <PublicVisibilityPill
      isPublic={ev.status !== "draft"}
      pending={visibilityMut.isPending}
      {...(canManage
        ? {
            onToggle: (next: boolean) => {
              void visibilityMut.mutateAsync(next).catch(() => undefined);
            },
          }
        : {})}
    />
  );

  return (
    <div className="space-y-5">
      {tabFavicon}
      {isMobile ? (
        <div className="relative space-y-4">
          <MobileBackButton to="/workspace/tournaments" ariaLabel="Back to tournaments" floating />
          <EventHero
            id={id}
            name={ev.name}
            status={ev.status}
            tournamentCount={sections.length}
            visibility={visibilityPill}
            actions={
              canManage ? (
                <EventRegistrationLinkActions
                  eventId={id}
                  slug={ev.slug}
                  eventName={ev.name}
                  isPublic={ev.status !== "draft"}
                  onPublicChange={(isPublic) => visibilityMut.mutateAsync(isPublic)}
                  publicPending={visibilityMut.isPending}
                />
              ) : null
            }
          />
          <DetailInfoStrip
            startDate={ev.start_date}
            endDate={ev.end_date}
            venue={ev.venue}
            location={[ev.city, ev.country].filter(Boolean).join(", ") || null}
            playerCount={sections.reduce((sum, section) => sum + section.player_count, 0)}
            sectionCount={sections.length}
          />
        </div>
      ) : null}

      <div className={isMobile ? "hidden" : undefined}>
        <div className="space-y-3">
          <EventHero
            id={id}
            name={ev.name}
            status={ev.status}
            tournamentCount={sections.length}
            visibility={visibilityPill}
            actions={
              canManage ? (
                <EventRegistrationLinkActions
                  eventId={id}
                  slug={ev.slug}
                  eventName={ev.name}
                  isPublic={ev.status !== "draft"}
                  onPublicChange={(isPublic) => visibilityMut.mutateAsync(isPublic)}
                  publicPending={visibilityMut.isPending}
                />
              ) : null
            }
          />
          <DetailInfoStrip
            startDate={ev.start_date}
            endDate={ev.end_date}
            venue={ev.venue}
            location={[ev.city, ev.country].filter(Boolean).join(", ") || null}
            playerCount={sections.reduce((sum, section) => sum + section.player_count, 0)}
            sectionCount={sections.length}
          />
        </div>
      </div>

      <Tabs
        value={
          ((tab === "details" || tab === "feedback") && !canManage) ||
          (tab === "registration" && !canSeeEventPlayers)
            ? "sections"
            : tab
        }
        onValueChange={(tab) =>
          void navigate({
            to: "/events/$id",
            params: { id },
            search: { tab },
            replace: true,
            viewTransition: false,
            resetScroll: false,
          })
        }
        className="event-workspace"
      >
        <CenterTabBar
          label="Event navigation"
          variant="pill"
          value={
            ((tab === "details" || tab === "feedback") && !canManage) ||
            (tab === "registration" && !canSeeEventPlayers)
              ? "sections"
              : (tab ?? "sections")
          }
          tabs={[
            { value: "sections", label: "Tournaments" },
            ...(canSeeEventPlayers ? [{ value: "registration", label: "Players" }] : []),
            ...(canManage
              ? [
                  { value: "details", label: "Event details" },
                  { value: "feedback", label: "Feedback form" },
                ]
              : []),
          ]}
          onChange={(tab) =>
            void navigate({
              to: "/events/$id",
              params: { id },
              search: { tab },
              replace: true,
              viewTransition: false,
              resetScroll: false,
            })
          }
        />

        <TabsContent value="sections" className="pt-1">
          <EventTournamentsPanel
            event={ev}
            sections={sections}
            loading={sectionsQuery.isLoading}
            canManage={canManage}
            attachable={attachableQuery.data ?? []}
            attachPending={attachMut.isPending}
            onOpen={(s) => void navigate({ to: "/tournaments/$slug", params: { slug: s.slug } })}
            onNew={() => setOpenCreate(true)}
            onAttach={(tournamentId) => attachMut.mutate(tournamentId)}
            onDetach={(s) => {
              if (
                confirm(`Detach "${s.name}" from this event? The tournament itself is kept intact.`)
              )
                detachMut.mutate(s.id);
            }}
          />
        </TabsContent>

        {/* Internal tab id stays "registration" so existing deep links keep working. */}
        <TabsContent value="registration" className="space-y-4 pt-4">
          <EventPlayerWorkspace
            eventId={ev.id}
            sections={sections}
            onCreateSection={canManage ? () => setOpenCreate(true) : undefined}
            onQuickCreateSection={
              canManage
                ? async () => {
                    await createFn({
                      data: {
                        name: ev.name,
                        event_id: id,
                        num_rounds: 5,
                        pairing_system: "dutch_swiss",
                        mode: "offline",
                        tiebreak_order: [],
                        is_public: false,
                      },
                    });
                    await qc.invalidateQueries({ queryKey: ["event-sections", id] });
                    invalidate();
                  }
                : undefined
            }
          />
        </TabsContent>
        {canManage && (
          <TabsContent value="feedback" className="pt-4">
            <FeedbackFormPanel
              target={{ event_id: ev.id }}
              slug={ev.slug}
              eligibility={{
                eventStatus: ev.status,
                eventTournamentStatuses: sections.map((section) => section.status),
              }}
            />
          </TabsContent>
        )}
        {canManage && (
          <TabsContent value="details" className="space-y-4 pt-4">
            <EventDetailsPanel
              id={id}
              onArchive={() => setArchiveOpen(true)}
              onRestore={() =>
                isLegacyArchivedEvent(ev)
                  ? setLegacyRestoreOpen(true)
                  : restoreMut.mutate(undefined)
              }
              onDelete={() => setDeleteOpen(true)}
              lifecycleBusy={
                archiveMut.isPending || restoreMut.isPending || removeEventMut.isPending
              }
              onCancel={() =>
                void navigate({
                  to: "/events/$id",
                  params: { id },
                  search: { tab: "sections" },
                  replace: true,
                })
              }
            />
            <EventHomepageVisibilitySection eventId={id} slug={ev.slug} />
          </TabsContent>
        )}
      </Tabs>

      <TournamentForm
        open={openCreate}
        onOpenChange={setOpenCreate}
        lockedEventId={id}
        submitting={createMut.isPending}
        onSubmit={(values) => createMut.mutate(values)}
      />

      <EventArchiveDialog
        target={archiveOpen ? { id: ev.id, name: ev.name } : null}
        busy={archiveMut.isPending}
        onCancel={() => setArchiveOpen(false)}
        onConfirm={() => archiveMut.mutate()}
      />

      <LegacyEventRestoreDialog
        eventName={ev.name}
        open={legacyRestoreOpen}
        pending={restoreMut.isPending}
        onOpenChange={setLegacyRestoreOpen}
        onConfirm={(status) => restoreMut.mutate(status)}
      />

      <EventPermanentDeleteDialog
        target={deleteOpen ? { id: ev.id, name: ev.name } : null}
        onCancel={() => setDeleteOpen(false)}
        busy={removeEventMut.isPending}
        onConfirm={(confirmation) => removeEventMut.mutate(confirmation)}
      />
    </div>
  );
}
