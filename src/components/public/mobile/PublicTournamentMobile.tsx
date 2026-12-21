import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Ellipsis, Printer, RadioTower } from "lucide-react";
import { cn } from "@/lib/utils";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { ResultsStandingsTable } from "@/components/public/ResultsStandingsTable";
import { BracketView } from "@/components/playoffs/BracketView";
import { FinalResultsView } from "@/components/final-results/FinalResultsView";
import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import { PublicMobileBoards } from "@/components/public/mobile/PublicMobileBoards";
import { registrationNumbersOf } from "@/lib/reports/tournament-reports";
import { deriveFinalResults } from "@/services/final-results/final-results.helpers";
import type { CrossTable } from "@/services/crosstable/crossTable.functions";
import type { PlayoffBundle } from "@/services/playoffs/playoffs.types";
import type { PublicStandings, PublicTournamentSnapshot } from "@/services/public/public.types";
import { PUBLIC_TOURNAMENT_TABS, type PublicTournamentTab } from "@/lib/tournaments/public-tabs";

const TAB_LABELS: Record<PublicTournamentTab, string> = {
  results: "Results",
  pairings: "Pairings",
  players: "Players",
};

interface Props {
  slug: string;
  snapshot: PublicTournamentSnapshot;
  standings: PublicStandings;
  playoff: PlayoffBundle | null;
  configurationReview: boolean;
  live: boolean;
  tab: PublicTournamentTab;
  onTabChange: (tab: PublicTournamentTab) => void;
  activeRoundNumber?: number;
  onRoundChange: (round: number) => void;
  crossTable: CrossTable;
}

function SectionHead({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="px-[18px] pt-5 pb-0.5">
      <h2 className="text-[19px] font-bold tracking-tight text-foreground">{title}</h2>
      {subtitle ? (
        <p className="mt-0.5 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
          {subtitle}
        </p>
      ) : null}
    </header>
  );
}

/**
 * Mobile-only presentation of the public tournament portal. Every value comes
 * from the same snapshot/standings projection the desktop view renders — no
 * scoring, tie-break or visibility logic lives here.
 */
export function PublicTournamentMobile({
  slug,
  snapshot,
  standings,
  playoff,
  configurationReview,
  live,
  tab,
  onTabChange,
  activeRoundNumber,
  onRoundChange,
}: Props) {
  const t = snapshot.tournament;
  const rounds = useMemo(
    () => [...snapshot.rounds].sort((a, b) => a.round_number - b.round_number),
    [snapshot.rounds],
  );
  const activeRound = useMemo(
    () => rounds.find((r) => r.round_number === activeRoundNumber) ?? rounds[rounds.length - 1],
    [rounds, activeRoundNumber],
  );
  const registrationNumbers = useMemo(() => registrationNumbersOf(snapshot), [snapshot]);
  const finalResults = useMemo(
    () =>
      deriveFinalResults(standings.rows, playoff, {
        tournament_status: t.status,
        playoff_configuration_review: configurationReview,
      }),
    [configurationReview, playoff, standings.rows, t.status],
  );

  return (
    <div className="public-ui public-mobile flex min-h-[100dvh] w-full max-w-full flex-col overflow-x-hidden">
      <PublicResultsHeader appearanceControls />

      <main className="flex-1 pb-6">
        <div className="px-[18px] pt-4">
          {t.event ? (
            <Link
              to="/event/$slug"
              params={{ slug: t.event.slug }}
              className="no-print -ml-1 mb-3 inline-flex items-center gap-0.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
              {t.event.name}
            </Link>
          ) : null}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2.5">
            <h1 className="min-w-0 truncate text-2xl font-extrabold leading-[1.1] text-foreground">
              {t.name}
            </h1>
            <span className="flex shrink-0 items-center gap-1.5">
              {live && (
                <Badge variant="outline" className="gap-1 px-2 py-0 text-[11px]">
                  <RadioTower className="size-3" aria-hidden="true" /> Live
                </Badge>
              )}
              <TournamentStatusBadge tournament={t} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="More actions"
                    className="no-print grid size-[30px] shrink-0 place-items-center rounded-full border border-border bg-card text-muted-foreground transition-colors active:bg-muted"
                  >
                    <Ellipsis className="size-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem asChild>
                    <Link to="/t/$slug/print" params={{ slug }}>
                      <Printer className="mr-2 size-4" aria-hidden="true" />
                      Print
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          </div>
          <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
            {t.pairing_system === "dutch_swiss" ? "Dutch Swiss" : t.pairing_system} · {t.num_rounds}{" "}
            rounds · {snapshot.players.length} players · Round {t.current_round || 0} of{" "}
            {t.num_rounds}
          </p>
        </div>

        <div
          className="no-print mt-4 flex gap-6 overflow-x-auto border-b border-border px-[18px] scrollbar-hide"
          role="tablist"
          aria-label="Tournament sections"
        >
          {PUBLIC_TOURNAMENT_TABS.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={value === tab}
              onClick={() => onTabChange(value)}
              className={cn(
                "shrink-0 whitespace-nowrap border-b-[2.5px] pt-2.5 pb-3 text-[15px] font-semibold transition-colors",
                value === tab
                  ? "border-primary font-bold text-foreground"
                  : "border-transparent font-semibold text-muted-foreground",
              )}
            >
              {TAB_LABELS[value]}
            </button>
          ))}
        </div>

        {tab === "results" && (
          <section aria-label="Results">
            <div className="px-4 pt-3">
              <ResultsStandingsTable snapshot={{ ...snapshot, standings }} />
            </div>

            {(playoff || configurationReview) && (
              <section className="space-y-3 px-4 pt-6" aria-label="Playoff">
                <h2 className="text-[19px] font-bold tracking-tight text-foreground">Playoff</h2>
                {configurationReview && (
                  <p className="pm-card p-4 text-[13px] text-muted-foreground">
                    A playoff is required to decide the title. Official placings will appear after
                    the playoff is completed.
                  </p>
                )}
                {playoff && <BracketView bundle={playoff} />}
                <FinalResultsView
                  results={finalResults}
                  registrationNumbers={registrationNumbers}
                  publicTable
                />
              </section>
            )}
          </section>
        )}

        {tab === "pairings" && (
          <section aria-label="Pairings">
            <SectionHead
              title="Pairings"
              subtitle={activeRound ? `${t.name} — Round ${activeRound.round_number}` : undefined}
            />
            {rounds.length === 0 || !activeRound ? (
              <p className="pm-card mx-4 mt-4 px-5 py-8 text-center text-[14px] text-muted-foreground">
                Pairings for upcoming rounds will appear here once published.
              </p>
            ) : (
              <>
                <div
                  className="no-print mt-3 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-hide"
                  aria-label="Select round"
                >
                  {rounds.map((r) => (
                    <button
                      key={r.round_number}
                      type="button"
                      onClick={() => onRoundChange(r.round_number)}
                      aria-pressed={r.round_number === activeRound.round_number}
                      className={cn(
                        "shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold",
                        r.round_number === activeRound.round_number
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-muted-foreground",
                      )}
                    >
                      R{r.round_number}
                    </button>
                  ))}
                </div>
                <div className="px-4 pt-3">
                  <div className="pm-card">
                    <PublicMobileBoards round={activeRound} />
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {tab === "players" && (
          <section aria-label="Players">
            <SectionHead
              title="Players"
              subtitle={`${snapshot.players.length} player${
                snapshot.players.length === 1 ? "" : "s"
              } registered`}
            />
            <div className="px-4 pt-3">
              {snapshot.players.length === 0 ? (
                <p className="pm-card px-5 py-8 text-center text-[14px] text-muted-foreground">
                  No players registered yet.
                </p>
              ) : (
                <ul className="pm-card list-none">
                  {snapshot.players.map((player) => (
                    <li
                      key={player.id}
                      className="flex items-center gap-2.5 border-t border-border px-4 py-3.5 first:border-t-0"
                    >
                      <PlayerAvatar
                        name={player.name}
                        playerId={player.id}
                        className="size-[30px]"
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[15px] font-semibold text-foreground">
                          {player.name}
                        </span>
                        {player.registration_number ? (
                          <span className="truncate text-[12px] tabular-nums pm-faint">
                            {player.registration_number}
                          </span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        <p className="px-[18px] pt-5 text-[12px] pm-faint">
          Last updated{" "}
          <time dateTime={snapshot.fetched_at} suppressHydrationWarning>
            {new Date(snapshot.fetched_at).toLocaleTimeString()}
          </time>
        </p>
      </main>
    </div>
  );
}
