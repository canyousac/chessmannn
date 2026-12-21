import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CenterSection } from "@/components/registration/center/CenterSection";
import { PanelError } from "@/components/common/PanelStates";
import { TournamentStandingsSkeleton } from "@/components/tournaments/TournamentSkeletons";
import { FinalResultsView } from "./FinalResultsView";
import { PlayoffPreviewView } from "./PlayoffPreviewView";
import { ReportTableView } from "@/components/reports/ReportTableView";
import { getStandings } from "@/services/standings/standings.functions";
import { getPlayoff } from "@/services/playoffs/playoffs.functions";
import { deriveFinalResults } from "@/services/final-results/final-results.helpers";
import { derivePlayoffPreview } from "@/services/final-results/playoff-preview";
import { buildFinalResultsReport } from "@/lib/reports/final-results-reports";

interface Props {
  tournamentId: string;
  tournamentName: string;
  tournamentStatus: string;
  currentRound: number;
  numRounds: number;
}

/**
 * Organizer Final Results panel (Phase 14.1 / 14.2). Derives placings on the
 * client from the two reads the dashboard already performs — nothing is
 * persisted. Final Results stay hidden until the tournament (and any playoff)
 * is complete; a provisional Playoff Preview is shown meanwhile.
 */
export function FinalResultsPanel({
  tournamentId,
  tournamentName,
  tournamentStatus,
  currentRound,
  numRounds,
}: Props) {
  const fetchStandings = useServerFn(getStandings);
  const fetchPlayoff = useServerFn(getPlayoff);

  const standingsQ = useQuery({
    queryKey: ["standings", tournamentId, 0],
    queryFn: () => fetchStandings({ data: { tournament_id: tournamentId } }),
  });
  const playoffQ = useQuery({
    queryKey: ["playoff", tournamentId],
    queryFn: () => fetchPlayoff({ data: { tournament_id: tournamentId } }),
  });

  const results = useMemo(() => {
    if (!standingsQ.data) return null;
    return deriveFinalResults(standingsQ.data.rows, playoffQ.data ?? null, {
      tournament_status: tournamentStatus,
    });
  }, [standingsQ.data, playoffQ.data, tournamentStatus]);

  const preview = useMemo(() => {
    if (!standingsQ.data) return null;
    return derivePlayoffPreview(standingsQ.data.rows, playoffQ.data ?? null, {
      status: tournamentStatus,
      current_round: currentRound,
      num_rounds: numRounds,
    });
  }, [standingsQ.data, playoffQ.data, tournamentStatus, currentRound, numRounds]);

  if (standingsQ.isLoading || playoffQ.isLoading) {
    return <TournamentStandingsSkeleton label="Loading final results" />;
  }
  if (standingsQ.error || !results) {
    return (
      <PanelError
        message={
          standingsQ.error instanceof Error
            ? standingsQ.error.message
            : "Failed to load final results."
        }
      />
    );
  }

  return (
    <CenterSection title="Final results">
      <FinalResultsView results={results} />
      {preview && <PlayoffPreviewView preview={preview} />}
      {results.status !== "pending" && (
        <ReportTableView table={buildFinalResultsReport(results, tournamentName)} />
      )}
    </CenterSection>
  );
}
