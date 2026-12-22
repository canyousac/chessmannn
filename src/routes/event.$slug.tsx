import { sectionColor } from "@/lib/events/section-color";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { TabStatusFavicon } from "@/components/common/TabStatusFavicon";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays, Clock, MapPin, Users } from "lucide-react";
import { StatusPill } from "@/components/common/StatusPill";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import { Button } from "@/components/ui/button";
import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import { PublicAppearanceMenuButton } from "@/components/public/PublicAppearanceControls";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { ChessManagerAIChat } from "@/components/ai/ChessManagerAIChat";
import { PublicPromoAd } from "@/components/ads/PromoAdCard";
import { PublicFullPageCampaign } from "@/components/ads/FullPageCampaign";
import { slotsForPublicEvent } from "@/lib/ads/ads";
import { PublicOfflineState } from "@/components/public/PublicOfflineState";
import { ListingHypeButton } from "@/components/public/HypeButton";
import { usePublicListingRegistration } from "@/hooks/usePublicListingRegistration";
import { PublicFeedbackPrompt } from "@/components/feedback/PublicFeedbackPrompt";
import { publicEventQueryOptions } from "@/services/events/events.queries";
import {
  formatEventDates,
  resolvePublicEventDisplayStatus,
  resolveSectionInfo,
} from "@/services/events/event-helpers";

export const Route = createFileRoute("/event/$slug")({
  loader: async ({ context, params }) => {
    try {
      return await context.queryClient.ensureQueryData(publicEventQueryOptions(params.slug));
    } catch (error) {
      // Unknown or invalid slug stays a 404; offline events are a typed
      // result, not an error, and fall through to the offline surface.
      const message = error instanceof Error ? error.message : "";
      if (/No public event found|Invalid event slug/i.test(message)) throw notFound();
      throw error;
    }
  },
  head: ({ loaderData }) => {
    if (!loaderData || loaderData.state === "offline") {
      const offline = loaderData?.state === "offline";
      return {
        meta: [
          {
            title: offline
              ? "Event page offline — ChessManager"
              : "Event unavailable — ChessManager",
          },
          {
            name: "description",
            content: offline
              ? "This event page is currently offline."
              : "This event page is unavailable.",
          },
          { name: "robots", content: "noindex" },
        ],
      };
    }
    const event = loaderData.snapshot.event;
    const title = `${event.name} — Event Results`;
    const description =
      event.description?.trim() || `Schedule, venue and tournament sections for ${event.name}.`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
      links: [
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&display=swap",
        },
      ],
    };
  },
  component: PublicEventPage,
  notFoundComponent: EventNotFound,
});

function EventNotFound() {
  return (
    <div className="public-ui bg-background text-foreground flex min-h-screen flex-col">
      <PublicResultsHeader appearanceControls />
      <main className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <div className="text-center">
          <h1 className="text-xl font-medium">Event not found</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            This event link does not match any published event.
          </p>
        </div>
      </main>
    </div>
  );
}

function eventDateLabel(start: string | null, end: string | null) {
  if (!start || !end) return formatEventDates(start, end);
  const first = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime()))
    return formatEventDates(start, end);
  const month = (date: Date) =>
    date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  if (start === end) return `${month(first)} ${first.getUTCDate()}, ${first.getUTCFullYear()}`;
  if (
    first.getUTCFullYear() === last.getUTCFullYear() &&
    first.getUTCMonth() === last.getUTCMonth()
  ) {
    return `${month(first)} ${first.getUTCDate()} – ${last.getUTCDate()}, ${last.getUTCFullYear()}`;
  }
  return `${month(first)} ${first.getUTCDate()} – ${month(last)} ${last.getUTCDate()}, ${last.getUTCFullYear()}`;
}

function dayProgress(start: string | null, end: string | null, fetchedAt: string) {
  if (!start || !end) return null;
  const startDay = Date.parse(`${start}T00:00:00Z`);
  const endDay = Date.parse(`${end}T00:00:00Z`);
  const nowDay = Date.parse(fetchedAt.slice(0, 10) + "T00:00:00Z");
  if (![startDay, endDay, nowDay].every(Number.isFinite) || endDay < startDay) return null;
  const total = Math.round((endDay - startDay) / 86400000) + 1;
  const day = Math.round((nowDay - startDay) / 86400000) + 1;
  const active = Math.max(0, Math.min(total, day));
  const label =
    day < 1
      ? `Starts in ${1 - day} ${1 - day === 1 ? "day" : "days"}`
      : day > total
        ? "Ended"
        : day === total
          ? `Day ${day} of ${total} · last day`
          : `Day ${day} of ${total} · ${total - day} days left`;
  return { total, active, label };
}

function PublicEventPage() {
  const { slug } = Route.useParams();
  const initialData = Route.useLoaderData();
  const { data: refreshedData, error } = useQuery(publicEventQueryOptions(slug));
  const registration = usePublicListingRegistration("event", slug);
  const data = refreshedData ?? initialData;
  if (error || !data) {
    return (
      <div className="public-ui bg-background text-foreground flex min-h-screen flex-col">
        <PublicResultsHeader appearanceControls />
        <main className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center px-4 py-8 sm:px-6">
          <div className="text-center">
            <h1 className="text-xl font-medium">Event unavailable</h1>
            <p className="text-muted-foreground mt-2 text-sm">
              {error instanceof Error ? error.message : "This event is not published."}
            </p>
          </div>
        </main>
      </div>
    );
  }

  if (data.state === "offline") return <PublicOfflineState entity="event" />;

  const { event, sections } = data.snapshot;
  const location = [event.venue, event.city, event.country].filter(Boolean).join(", ");
  const totalPlayers = sections.reduce((sum, s) => sum + (s.player_count ?? 0), 0);
  const eventDisplayStatus = resolvePublicEventDisplayStatus(event.status, sections);
  const progress = dayProgress(event.start_date, event.end_date, data.snapshot.fetched_at);
  const sectionSummary = sections.map((s) => `${s.name} ${s.player_count}`).join(", ");

  return (
    <div className="public-ui event-public min-h-screen">
      <TabStatusFavicon status={eventDisplayStatus} />
      <div className="event-public-shell">
        <header className="event-public-nav">
          <div className="flex min-w-0 items-center gap-2">
            <ChessManagerLogo className="hidden h-8 w-auto min-w-0 shrink md:block" />
          </div>
          <PublicAppearanceMenuButton />
        </header>

        <main className="event-public-main">
          <header>
            <p className="event-public-eyebrow">Event</p>
            <div className="event-public-title-row">
              <h1 className="min-w-0 break-words">{event.name}</h1>
              <StatusPill status={eventDisplayStatus} className="event-public-status" />
            </div>
            <div className="event-public-actions no-print">
              {registration.data?.available && registration.data.href ? (
                <Button
                  asChild
                  size="lg"
                  variant="default"
                  className="event-public-go event-public-register"
                >
                  <Link to="/register/event/$slug" params={{ slug: event.slug }}>
                    Register
                  </Link>
                </Button>
              ) : registration.isPending ? null : (
                <Button
                  asChild
                  size="lg"
                  variant="default"
                  className="event-public-go event-public-view"
                >
                  <Link to="/event/$slug" params={{ slug: event.slug }}>
                    View event
                  </Link>
                </Button>
              )}
              <ListingHypeButton
                listingType="event"
                listingId={event.id}
                listingName={event.name}
              />
            </div>
          </header>

          <section className="event-public-summary" aria-label="Event details">
            <div className="event-public-segment">
              <span className="event-public-icon">
                <CalendarDays aria-hidden className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="event-public-key">Dates</div>
                <div className="event-public-value">
                  {eventDateLabel(event.start_date, event.end_date)}
                </div>
                {progress && (
                  <>
                    <div className="event-public-sub event-public-progress-label">
                      {progress.label.split(" · ")[0]}
                      {progress.label.includes(" · ") && (
                        <span className="event-public-progress-rest">
                          {` · ${progress.label.split(" · ")[1]}`}
                        </span>
                      )}
                    </div>
                    <div className="event-public-mini" aria-hidden="true">
                      {Array.from({ length: Math.min(progress.total, 31) }, (_, index) => (
                        <span
                          key={index}
                          className={
                            index <
                            Math.ceil(
                              (progress.active / progress.total) * Math.min(progress.total, 31),
                            )
                              ? "is-active"
                              : ""
                          }
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="event-public-segment">
              <span className="event-public-icon">
                <MapPin aria-hidden className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="event-public-key">Venue</div>
                <div className="event-public-value break-words">
                  {event.venue || event.city || "TBC"}
                </div>
                {location && (
                  <div className="event-public-sub">
                    {[event.city, event.country].filter(Boolean).join(", ") || location}
                  </div>
                )}
              </div>
            </div>
            <div className="event-public-segment">
              <span className="event-public-icon">
                <Users aria-hidden className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="event-public-key">Field</div>
                <div className="event-public-value">
                  {totalPlayers} <small>{totalPlayers === 1 ? "player" : "players"}</small>
                </div>
                <div className="event-public-sub">
                  <strong>
                    {sections.length} {sections.length === 1 ? "section" : "sections"}
                  </strong>
                  {sectionSummary && (
                    <span className="event-public-field-rest">{` · ${sectionSummary}`}</span>
                  )}
                </div>
                {totalPlayers > 0 && (
                  <div className="event-public-field-bars" role="img" aria-label={sectionSummary}>
                    {sections
                      .map((s, index) => ({ s, color: sectionColor(index) }))
                      .filter(({ s }) => s.player_count > 0)
                      .map(({ s, color }) => (
                        <span
                          key={s.slug}
                          style={{ flexGrow: s.player_count, background: color }}
                        />
                      ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          <PublicFeedbackPrompt key={event.slug} kind="event" slug={event.slug} />

          <section aria-labelledby="event-sections-heading" className="event-public-section">
            <div className="event-public-section-head">
              <h2 id="event-sections-heading">Tournaments</h2>
              <p className="event-public-hint">
                Select a section to view standings, pairings, and results
              </p>
            </div>

            {sections.length === 0 ? (
              <p className="text-muted-foreground py-6 text-sm">No public sections yet.</p>
            ) : (
              <div className="event-public-cards">
                {sections.map((s) => {
                  const info = resolveSectionInfo(event, s);
                  return (
                    <article key={s.slug} className="event-public-card flex min-w-0 flex-col">
                      <div className="event-public-card-title flex min-w-0 items-center justify-between gap-3">
                        <h3 className="min-w-0 break-words">{s.name}</h3>
                        <TournamentStatusBadge
                          tournament={s}
                          className="event-public-status shrink-0 rounded-full"
                        />
                      </div>

                      <div className="event-public-card-details">
                        <p className="event-public-row flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Clock className="size-[16px] shrink-0" aria-hidden />
                          <span className="min-w-0">
                            <strong>
                              Round {s.current_round} of {s.num_rounds}
                            </strong>
                            {" · "}
                            {s.player_count} {s.player_count === 1 ? "player" : "players"}
                          </span>
                          {s.num_rounds > 0 ? (
                            <span
                              className="event-public-pips ml-auto flex shrink-0"
                              aria-hidden="true"
                            >
                              {Array.from({ length: Math.min(s.num_rounds, 8) }, (_, index) => (
                                <span
                                  key={index}
                                  className={
                                    index <
                                    Math.ceil(
                                      (s.current_round / s.num_rounds) * Math.min(s.num_rounds, 8),
                                    )
                                      ? "is-active"
                                      : ""
                                  }
                                />
                              ))}
                            </span>
                          ) : null}
                        </p>
                        <p className="event-public-row flex items-start gap-2">
                          <MapPin className="mt-0.5 size-[16px] shrink-0" aria-hidden />
                          <span className="min-w-0 break-words">
                            {formatEventDates(info.start_date, info.end_date)}
                            {info.venue ? ` · ${info.venue}` : ""}
                          </span>
                        </p>
                      </div>

                      <div className="mt-auto pt-3">
                        <Button
                          asChild
                          size="lg"
                          variant="default"
                          className="event-public-go [&_svg]:transition-transform [&_svg]:duration-200 hover:[&_svg]:translate-x-1 motion-reduce:[&_svg]:transition-none"
                        >
                          <Link
                            to="/t/$slug"
                            params={{ slug: s.slug }}
                            search={{ tab: "results" as const }}
                          >
                            View results
                            <ArrowRight className="ml-1 size-4" aria-hidden />
                          </Link>
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <footer className="event-public-footer">
            Last updated{" "}
            <time dateTime={data.snapshot.fetched_at} suppressHydrationWarning>
              {new Date(data.snapshot.fetched_at).toLocaleTimeString()}
            </time>
          </footer>
        </main>
      </div>
      <PublicPromoAd slots={slotsForPublicEvent()} />
      <PublicFullPageCampaign />
      <ChessManagerAIChat
        key={event.slug}
        context={{
          contextType: "event",
          eventSlug: event.slug,
          eventName: event.name,
          tournaments: sections.map((s) => ({ name: s.name, status: s.status })),
        }}
      />
    </div>
  );
}
