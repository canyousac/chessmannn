// Classic (pre–Artwork Themes) event page, verbatim from the checkpoint; shown
// when Settings → Try New Features → Artwork Themes is off.
import { sectionColor } from "@/lib/events/section-color";
import { useMemo, useState } from "react";
import { TabStatusFavicon } from "@/components/common/TabStatusFavicon";
import { toastError } from "@/lib/errors/toast";
import { Link, getRouteApi, useNavigate } from "@tanstack/react-router";
import { CalendarDays, ChevronLeft, MapPin, Plus, Unlink } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileTopBar } from "@/components/mobile/mobile-ui";
import { RowActions } from "@/components/common/RowActions";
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
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DetailInfoStrip } from "@/components/common/DetailInfoStrip";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { CenterTabBar } from "@/components/registration/center/CenterShell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EventRegistrationLinkActions } from "@/components/events/EventRegistrationLinkActions";
import { PublicVisibilityPill } from "@/components/common/PublicVisibilityPill";
import { EventPlayerWorkspace } from "@/components/events/EventPlayerWorkspace";
import { EventDetailsPanel } from "@/components/events/EventDetailsPanel";
import { EventHomepageVisibilitySection } from "@/components/events/EventHomepageVisibilitySection";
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
import {
  formatEventDates,
  resolveSectionInfo,
  resolvePublicEventDisplayStatus,
} from "@/services/events/event-helpers";
import type { EventStatus } from "@/services/events/events.types";
import { createTournament } from "@/services/tournament/tournaments.functions";
import type { TournamentInput } from "@/services/tournament/tournaments.schema";
import { useWorkspaceAccess } from "@/hooks/useWorkspaceAccess";
import {
  canManageStructure as canManageStructureFor,
  canManageEvent,
  tournamentPermissions,
} from "@/services/academy/workspace-capabilities";
import { FeedbackFormPanel } from "@/components/feedback/FeedbackFormPanel";

const Route = getRouteApi("/_authenticated/events/$id");

const CELL = "px-5 py-4 align-middle";

// One size for every control in the Tournaments header (select, Attach, New
// tournament). The height has to be pinned at both breakpoints: a bare `h-11`
// loses to the `sm:h-8` that Button's `size="sm"` carries, which left the
// dropdown visibly taller than its neighbours.
const ATTACH_CONTROL = "h-11 rounded-full px-4 text-[0.8125rem] sm:h-9 sm:px-4";

export function ClassicEventDetailPage() {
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
  const [attachId, setAttachId] = useState<string>("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const eventQuery = useQuery({
    queryKey: ["event", id],
    queryFn: () => eventFn({ data: { id } }),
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
      setAttachId("");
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

  return (
    <div className="space-y-5">
      {tabFavicon}
      {isMobile ? (
        <div className="space-y-4">
          <MobileTopBar
            leading={
              <Link
                to="/workspace/tournaments"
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
                {ev.name}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-[0.8125rem] text-text-secondary">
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
              </p>
            </div>
            {canManage ? (
              <div className="shrink-0 justify-self-end">
                <EventRegistrationLinkActions
                  eventId={id}
                  slug={ev.slug}
                  eventName={ev.name}
                  isPublic={ev.status !== "draft"}
                  onPublicChange={(isPublic) => visibilityMut.mutateAsync(isPublic)}
                  publicPending={visibilityMut.isPending}
                />
              </div>
            ) : null}
          </div>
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
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex min-w-0 items-center gap-3">
                <h1 className="truncate text-3xl font-semibold tracking-tight">{ev.name}</h1>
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
              </div>
            </div>
            <div className={cn("flex shrink-0 items-center gap-2", !canManage && "hidden")}>
              <EventRegistrationLinkActions
                eventId={id}
                slug={ev.slug}
                eventName={ev.name}
                isPublic={ev.status !== "draft"}
                onPublicChange={(isPublic) => visibilityMut.mutateAsync(isPublic)}
                publicPending={visibilityMut.isPending}
              />
            </div>
          </div>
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

        <TabsContent value="sections" className="space-y-5 pt-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <h2 className="text-2xl font-medium tracking-normal">Tournaments</h2>
            <div
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex sm:items-center",
                !canManage && "hidden",
              )}
            >
              <Select value={attachId} onValueChange={setAttachId}>
                <SelectTrigger
                  className={cn(ATTACH_CONTROL, "w-full border-hairline bg-surface-0 sm:w-56")}
                  aria-label="Attach existing tournament"
                >
                  <SelectValue placeholder="Attach existing tournament" />
                </SelectTrigger>
                <SelectContent>
                  {(attachableQuery.data ?? []).map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="outline"
                className={cn(ATTACH_CONTROL, "shrink-0")}
                disabled={!attachId || attachMut.isPending}
                onClick={() => attachMut.mutate(attachId)}
              >
                Attach
              </Button>
              <Button
                size="sm"
                className={cn(ATTACH_CONTROL, "col-span-2 shrink-0 sm:col-span-1")}
                onClick={() => setOpenCreate(true)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New tournament
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-[24px] border border-hairline bg-surface-0">
            <div className="hidden w-full overflow-x-auto sm:block">
              <table className="w-full min-w-[760px] border-collapse type-footnote">
                <thead>
                  <tr className="h-[76px] bg-surface-2 text-left text-text-secondary">
                    <th className={cn(CELL, "font-medium")}>Tournament</th>
                    <th className={cn(CELL, "w-20 font-medium")}>Rounds</th>
                    <th className={cn(CELL, "w-20 font-medium")}>Players</th>
                    <th className={cn(CELL, "w-32 font-medium")}>Status</th>
                    <th className={cn(CELL, "font-medium")}>Venue / dates</th>
                    <th className={cn(CELL, "w-16 text-right font-medium")}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sectionsQuery.isLoading ? (
                    <tr className="border-t border-hairline">
                      <td colSpan={6} className="px-3 py-6 text-center text-text-muted">
                        Loading…
                      </td>
                    </tr>
                  ) : sections.length === 0 ? (
                    <tr className="border-t border-hairline">
                      <td colSpan={6} className="px-3 py-6 text-center text-text-muted">
                        No tournaments yet.
                      </td>
                    </tr>
                  ) : (
                    sections.map((s) => {
                      const info = resolveSectionInfo(ev, s);
                      const open = () =>
                        navigate({ to: "/tournaments/$slug", params: { slug: s.slug } });
                      return (
                        <tr
                          key={s.id}
                          tabIndex={0}
                          role="link"
                          aria-label={`Open tournament ${s.name}`}
                          className="h-[76px] cursor-pointer border-t border-hairline transition-colors hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={open}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              open();
                            }
                          }}
                        >
                          <td className={CELL}>
                            <div
                              className="flex min-w-0 items-center gap-2.5 font-medium"
                              style={{ color: sectionColor(sections.indexOf(s)) }}
                            >
                              <i
                                aria-hidden
                                className="size-2 shrink-0 rounded-full"
                                style={{ background: sectionColor(sections.indexOf(s)) }}
                              />
                              <span className="truncate">{s.name}</span>
                            </div>
                          </td>
                          <td className={cn(CELL, "text-text-secondary")}>{s.num_rounds}</td>
                          <td className={cn(CELL, "text-text-secondary")}>{s.player_count}</td>
                          <td className={CELL}>
                            <TournamentStatusBadge tournament={s} />
                          </td>
                          <td className={cn(CELL, "max-w-[1px] text-text-secondary")}>
                            <div className="truncate">
                              {info.venue ?? "—"}
                              {info.inherited.venue ? " (inherited)" : ""} ·{" "}
                              {formatEventDates(info.start_date, info.end_date)}
                            </div>
                          </td>
                          <td
                            className={cn(CELL, "text-right")}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <div
                              className={cn(
                                "flex items-center justify-end",
                                !canManage && "hidden",
                              )}
                            >
                              <RowActions label={`Actions for ${s.name}`}>
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onSelect={() => {
                                    if (
                                      confirm(
                                        `Detach "${s.name}" from this event? The tournament itself is kept intact.`,
                                      )
                                    )
                                      detachMut.mutate(s.id);
                                  }}
                                >
                                  <Unlink className="mr-2 h-4 w-4" />
                                  Detach
                                </DropdownMenuItem>
                              </RowActions>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-hairline sm:hidden">
              {sectionsQuery.isLoading ? (
                <p className="px-5 py-8 text-center type-footnote text-text-muted">Loading…</p>
              ) : sections.length === 0 ? (
                <p className="px-5 py-8 text-center type-footnote text-text-muted">
                  No tournaments yet.
                </p>
              ) : (
                sections.map((s) => {
                  const info = resolveSectionInfo(ev, s);
                  const open = () =>
                    navigate({ to: "/tournaments/$slug", params: { slug: s.slug } });
                  return (
                    <div key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-5 py-5">
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-auto min-w-0 justify-start rounded-none p-0 text-left hover:bg-transparent"
                        onClick={open}
                      >
                        <span className="min-w-0">
                          <div
                            className="truncate text-base font-semibold"
                            style={{ color: sectionColor(sections.indexOf(s)) }}
                          >
                            {s.name}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 type-caption-1 text-text-secondary">
                            <span>{s.player_count} players</span>
                            <span>{s.num_rounds} rounds</span>
                          </div>
                          <div className="mt-2 flex min-w-0 items-center gap-1.5 type-caption-1 text-text-muted">
                            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {info.venue ?? "Venue TBC"}
                              {info.inherited.venue ? " (inherited)" : ""}
                            </span>
                          </div>
                          <div className="mt-1 flex min-w-0 items-center gap-1.5 type-caption-1 text-text-muted">
                            <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {formatEventDates(info.start_date, info.end_date)}
                            </span>
                          </div>
                        </span>
                      </Button>
                      <div className="flex flex-col items-end justify-between gap-3">
                        <TournamentStatusBadge tournament={s} />
                        <div className={cn(!canManage && "hidden")}>
                          <RowActions label={`Actions for ${s.name}`}>
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onSelect={() => {
                                if (
                                  confirm(
                                    `Detach "${s.name}" from this event? The tournament itself is kept intact.`,
                                  )
                                )
                                  detachMut.mutate(s.id);
                              }}
                            >
                              <Unlink className="mr-2 h-4 w-4" />
                              Detach
                            </DropdownMenuItem>
                          </RowActions>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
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
