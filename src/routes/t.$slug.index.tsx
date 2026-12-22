import { useEffect, useMemo } from "react";
import { TabStatusFavicon } from "@/components/common/TabStatusFavicon";
import { getTournamentDisplayStatus } from "@/lib/tournaments/display-status";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, Flag, MoreVertical, Printer, RadioTower, Shuffle, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PublicTournamentResults } from "@/components/public/PublicTournamentResults";
import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import { ListingHypeButton } from "@/components/public/HypeButton";
import { usePublicListingRegistration } from "@/hooks/usePublicListingRegistration";
import { PublicTournamentSkeleton } from "@/components/public/PublicTournamentSkeleton";
import { PublicFeedbackPrompt } from "@/components/feedback/PublicFeedbackPrompt";
import { PublicAppearanceMenuButton } from "@/components/public/PublicAppearanceControls";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import { ChessManagerAIChat } from "@/components/ai/ChessManagerAIChat";
import { PublicPromoAd } from "@/components/ads/PromoAdCard";
import { PublicFullPageCampaign } from "@/components/ads/FullPageCampaign";
import { slotsForPublicTab } from "@/lib/ads/ads";
import { ReportTableView } from "@/components/reports/ReportTableView";
import { usePublicPlayoff } from "@/hooks/usePublicPlayoff";
import {
  evaluatePlayoffRequirement,
  playoffRequirementConfigFor,
  type RankedStandingsRow,
} from "@/services/playoffs/playoff-requirement";
import { usePublicTournament } from "@/hooks/usePublicTournament";
import { buildPairingsReport, buildClubReport } from "@/lib/reports/tournament-reports";
import {
  normalizePublicTournamentTab,
  PUBLIC_TOURNAMENT_TABS,
  type PublicTournamentTab,
} from "@/lib/tournaments/public-tabs";

const TAB_LABELS: Record<PublicTournamentTab, string> = {
  results: "Results",
  pairings: "Pairings",
  players: "Players",
};

interface Search {
  tab: PublicTournamentTab;
  round?: number;
}

export const Route = createFileRoute("/t/$slug/")({
  head: ({ params }) => {
    const title = `${params.slug} results — ChessManager`;
    const description = `Standings, tie-break points, round scores and pairings for ${params.slug}.`;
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
          href: "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap",
        },
      ],
    };
  },
  validateSearch: (search: Record<string, unknown>): Search => {
    const tab = normalizePublicTournamentTab(search.tab);
    const round = Number(search.round);
    return { tab, round: Number.isFinite(round) && round > 0 ? round : undefined };
  },
  // Page-shaped skeleton instead of the app-wide full-screen spinner if the
  // page ever suspends (e.g. client navigation before data is cached).
  pendingComponent: PublicTournamentSkeleton,
  component: PublicTournamentPage,
});

function PublicTournamentPage() {
  const { slug } = Route.useParams();
  const { tab, round } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { snapshot, standings, crossTable, isLoading, error, live } = usePublicTournament(slug);
  const { playoff } = usePublicPlayoff(slug);
  const registration = usePublicListingRegistration("tournament", slug);

  // Ctrl/Cmd+P prints the same full report set as the Print button.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        void navigate({ to: "/t/$slug/print", params: { slug }, search: { print: true } });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, slug]);

  // Phase 14.3.1 — the same pure evaluation the organizer sees, so spectators
  // never get standings published as final while a playoff is under review.
  const requirement = useMemo(() => {
    if (!snapshot || !standings) return null;
    return evaluatePlayoffRequirement({
      tournament: { status: snapshot.tournament.status },
      standings: standings.rows as unknown as RankedStandingsRow[],
      config: playoffRequirementConfigFor(playoff),
    });
  }, [snapshot, standings, playoff]);
  const configurationReview = !playoff && requirement?.status === "CONFIGURATION_REVIEW_REQUIRED";

  const activeRound = useMemo(() => {
    if (!snapshot) return undefined;
    return (
      snapshot.rounds.find((r) => r.round_number === round) ??
      snapshot.rounds[snapshot.rounds.length - 1]
    );
  }, [snapshot, round]);

  const table = useMemo(() => {
    if (!snapshot) return undefined;
    switch (tab) {
      case "players":
        return buildClubReport(snapshot);
      case "pairings":
        return activeRound ? buildPairingsReport(snapshot, activeRound) : undefined;
      case "results":
        return undefined;
    }
  }, [snapshot, tab, activeRound]);

  if (isLoading) {
    return (
      <>
        <div className="public-ui public-mobile flex min-h-screen flex-col md:hidden">
          <PublicResultsHeader appearanceControls />
          <main className="flex-1 px-4 py-8">
            <p className="pm-card p-10 text-center text-sm text-muted-foreground">
              Loading tournament…
            </p>
          </main>
        </div>
        <div className="public-ui hidden min-h-screen flex-col bg-background text-foreground md:flex">
          <PublicResultsHeader appearanceControls />
          <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
            <p className="p-10 text-center text-sm text-muted-foreground">Loading tournament…</p>
          </main>
        </div>
      </>
    );
  }
  if (error || !snapshot || !standings || !crossTable) {
    return (
      <>
        <div className="public-ui public-mobile flex min-h-screen flex-col md:hidden">
          <PublicResultsHeader appearanceControls />
          <main className="flex-1 px-4 py-8">
            <p role="alert" className="pm-card p-10 text-center text-sm text-muted-foreground">
              {error?.message ?? "Tournament unavailable."}
            </p>
          </main>
        </div>
        <div className="public-ui hidden min-h-screen flex-col bg-background text-foreground md:flex">
          <PublicResultsHeader appearanceControls />
          <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
            <p role="alert" className="p-10 text-center text-sm text-muted-foreground">
              {error?.message ?? "Tournament unavailable."}
            </p>
          </main>
        </div>
      </>
    );
  }

  const t = snapshot.tournament;
  const showRoundPicker = tab === "pairings";

  return (
    <>
      <TabStatusFavicon status={getTournamentDisplayStatus(t)} />
      <div className="public-ui event-public tournament-public">
        <div className="event-public-shell">
          <header className="event-public-nav">
            <div className="flex min-w-0 items-center gap-2">
              <ChessManagerLogo className="hidden h-8 w-auto min-w-0 shrink md:block" />
            </div>
            <PublicAppearanceMenuButton />
          </header>
          <main className="event-public-main">
            <header>
              {t.event ? (
                <Link
                  to="/event/$slug"
                  params={{ slug: t.event.slug }}
                  className="tournament-public-back no-print inline-flex w-fit items-center gap-0.5 transition-colors"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  {t.event.name}
                </Link>
              ) : (
                <p className="event-public-eyebrow">Tournament</p>
              )}
              <div className="tournament-public-heading">
                <div className="tournament-public-title min-w-0">
                  <h1 className="min-w-0 break-words">{t.name}</h1>
                  {!t.event && t.description ? (
                    <p className="line-clamp-2 text-sm text-muted-foreground sm:line-clamp-none">
                      {t.description}
                    </p>
                  ) : null}
                </div>
                <div className="tournament-public-status no-print flex flex-wrap items-center gap-2">
                  <TournamentStatusBadge tournament={t} />
                  {live && (
                    <Badge variant="outline" className="gap-1">
                      <RadioTower className="size-3" aria-hidden="true" /> Live
                    </Badge>
                  )}
                </div>
                <div className="tournament-public-actions no-print flex flex-wrap items-center gap-2">
                  <Button asChild variant="outline" size="sm">
                    <Link to="/t/$slug/print" params={{ slug }}>
                      <Printer className="mr-2 size-4" aria-hidden="true" />
                      Print
                    </Link>
                  </Button>
                </div>
                <div className="tournament-public-more no-print">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="icon" aria-label="More actions">
                        <MoreVertical className="size-5" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuItem asChild>
                        <Link to="/t/$slug/print" params={{ slug }}>
                          <Printer className="size-4" aria-hidden="true" /> Print
                        </Link>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              <div className="tournament-public-cta no-print">
                {!t.event ? (
                  registration.data?.available && registration.data.href ? (
                    <Button asChild size="lg" variant="default" className="event-public-go">
                      <Link to="/t/$slug/register" params={{ slug }}>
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
                      <Link to="/t/$slug" params={{ slug }} search={{ tab: "results" }}>
                        View tournament
                      </Link>
                    </Button>
                  )
                ) : null}
                <ListingHypeButton listingType="tournament" listingId={t.id} listingName={t.name} />
              </div>

              <section
                className="event-public-summary tournament-public-summary"
                aria-label="Tournament details"
              >
                <div className="event-public-segment">
                  <span className="event-public-icon">
                    <Shuffle className="size-[18px]" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="event-public-key">Format</div>
                    <div className="event-public-value break-words">
                      {t.pairing_system === "dutch_swiss"
                        ? "Dutch Swiss"
                        : t.pairing_system.replaceAll("_", " ")}
                    </div>
                    <div className="event-public-sub">{t.num_rounds} rounds</div>
                  </div>
                </div>
                <div className="event-public-segment">
                  <span className="event-public-icon">
                    <Users className="size-[18px]" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="event-public-key">Players</div>
                    <div className="event-public-value">
                      {snapshot.players.length} <small>players</small>
                    </div>
                    <div className="event-public-sub">
                      {snapshot.rounds.reduce(
                        (total, r) =>
                          total + r.pairings.filter((p) => p.result_code !== null).length,
                        0,
                      )}{" "}
                      games played
                    </div>
                  </div>
                </div>
                <div className="event-public-segment">
                  <span className="event-public-icon">
                    <Flag className="size-[18px]" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="event-public-key">Round</div>
                    <div className="event-public-value">
                      <span className="tournament-public-round-prefix">Round </span>
                      {t.current_round || 0} of {t.num_rounds}
                    </div>
                    <div className="event-public-sub">
                      {t.status === "finished"
                        ? "Completed"
                        : t.current_round
                          ? "In progress"
                          : "Not started"}
                    </div>
                    {t.num_rounds > 0 && (
                      <div
                        className="event-public-mini"
                        role="img"
                        aria-label={`Round ${t.current_round || 0} of ${t.num_rounds}`}
                      >
                        {Array.from({ length: Math.min(t.num_rounds, 24) }, (_, index) => (
                          <span
                            key={index}
                            className={
                              index <
                              Math.ceil(
                                (t.current_round / t.num_rounds) * Math.min(t.num_rounds, 24),
                              )
                                ? "is-active"
                                : ""
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
              {t.event ? (
                <PublicFeedbackPrompt key={t.event.slug} kind="event" slug={t.event.slug} />
              ) : (
                <PublicFeedbackPrompt key={t.slug} kind="tournament" slug={t.slug} />
              )}
              <nav className="tournament-public-tabs no-print" aria-label="Tournament sections">
                {PUBLIC_TOURNAMENT_TABS.map((value) => (
                  <Button
                    key={value}
                    type="button"
                    variant="ghost"
                    aria-current={tab === value ? "page" : undefined}
                    onClick={() =>
                      navigate({ search: (prev: Search) => ({ ...prev, tab: value }) })
                    }
                  >
                    {TAB_LABELS[value]}
                  </Button>
                ))}
              </nav>

              {showRoundPicker && snapshot.rounds.length > 0 && (
                <div className="no-print flex flex-wrap gap-1.5" aria-label="Select round">
                  {snapshot.rounds.map((r) => (
                    <Button
                      key={r.round_number}
                      size="sm"
                      variant={r.round_number === activeRound?.round_number ? "default" : "outline"}
                      onClick={() =>
                        navigate({ search: (prev: Search) => ({ ...prev, round: r.round_number }) })
                      }
                    >
                      R{r.round_number}
                    </Button>
                  ))}
                </div>
              )}
            </header>

            {tab === "results" ? (
              <PublicTournamentResults
                snapshot={snapshot}
                standings={standings}
                playoff={playoff}
                configurationReview={configurationReview}
              />
            ) : table ? (
              <ReportTableView table={table} publicTable />
            ) : (
              <p className="text-sm text-muted-foreground">No rounds have been published yet.</p>
            )}

            <footer className="event-public-footer">
              Last updated{" "}
              <time dateTime={snapshot.fetched_at} suppressHydrationWarning>
                {new Date(snapshot.fetched_at).toLocaleTimeString()}
              </time>
            </footer>
          </main>
        </div>
      </div>
      <PublicPromoAd slots={slotsForPublicTab(tab)} />
      <PublicFullPageCampaign />
      <ChessManagerAIChat
        key={t.id}
        context={{
          tournamentId: t.id,
          tournamentName: t.name,
          currentPage: tab === "results" ? "standings" : tab,
        }}
      />
    </>
  );
}
