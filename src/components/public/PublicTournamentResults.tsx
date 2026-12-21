import { useMemo } from "react";
import { BracketView } from "@/components/playoffs/BracketView";
import { FinalResultsView } from "@/components/final-results/FinalResultsView";
import { PlayoffPreviewView } from "@/components/final-results/PlayoffPreviewView";
import { ResultsStandingsTable } from "./ResultsStandingsTable";
import { registrationNumbersOf } from "@/lib/reports/tournament-reports";
import { deriveFinalResults } from "@/services/final-results/final-results.helpers";
import { derivePlayoffPreview } from "@/services/final-results/playoff-preview";
import type { PlayoffBundle } from "@/services/playoffs/playoffs.types";
import type { PublicStandings, PublicTournamentSnapshot } from "@/services/public/public.types";

interface Props {
  snapshot: PublicTournamentSnapshot;
  standings: PublicStandings;
  playoff: PlayoffBundle | null;
  configurationReview: boolean;
}

/**
 * One public Results experience built exclusively from the existing standings,
 * round-report, and final-results projections. No scoring is derived here.
 */
export function PublicTournamentResults({
  snapshot,
  standings,
  playoff,
  configurationReview,
}: Props) {
  const registrationNumbers = useMemo(() => registrationNumbersOf(snapshot), [snapshot]);

  const finalResults = useMemo(
    () =>
      deriveFinalResults(standings.rows, playoff, {
        tournament_status: snapshot.tournament.status,
        playoff_configuration_review: configurationReview,
      }),
    [configurationReview, playoff, snapshot.tournament.status, standings.rows],
  );
  const playoffPreview = useMemo(
    () =>
      derivePlayoffPreview(standings.rows, playoff, {
        status: snapshot.tournament.status,
        current_round: snapshot.tournament.current_round ?? 0,
        num_rounds: snapshot.tournament.num_rounds,
      }),
    [playoff, snapshot.tournament, standings.rows],
  );

  return (
    <div className="space-y-8">
      <ResultsStandingsTable snapshot={{ ...snapshot, standings }} />

      {(playoff || configurationReview) && (
        <section
          className="space-y-4 border-t border-border pt-6"
          aria-labelledby="playoff-results-heading"
        >
          <header className="space-y-1">
            <h2 id="playoff-results-heading" className="text-2xl font-bold tracking-tight">
              Playoff
            </h2>
            <p className="text-sm text-muted-foreground">
              Championship qualification and official finishing information.
            </p>
          </header>

          {configurationReview && (
            <div className="rounded border border-warning/40 bg-warning/10 p-4 text-sm">
              <p className="font-medium">Playoff Configuration Under Review</p>
              <p className="text-muted-foreground">
                A playoff is required to decide the title. The organizer is reviewing its
                configuration; official placings will appear after the playoff is completed.
              </p>
            </div>
          )}
          {playoff && playoff.playoff.status !== "completed" && (
            <div className="rounded border border-border bg-muted/40 p-4 text-sm">
              <p className="font-medium">Playoff Pending</p>
              <p className="text-muted-foreground">
                Waiting for the championship playoff to finish.
              </p>
            </div>
          )}
          {playoffPreview && <PlayoffPreviewView preview={playoffPreview} publicTable />}
          {playoff && <BracketView bundle={playoff} />}
          {(playoff || configurationReview) && (
            <FinalResultsView
              results={finalResults}
              registrationNumbers={registrationNumbers}
              publicTable
            />
          )}
        </section>
      )}
    </div>
  );
}
