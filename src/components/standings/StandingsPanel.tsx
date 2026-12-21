import { getOrganizerResultsSnapshot } from "@/services/public/organizerResults.functions";
import { ResultsStandingsTable } from "@/components/public/ResultsStandingsTable";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CenterSection } from "@/components/registration/center/CenterSection";
import { PanelError } from "@/components/common/PanelStates";
import { TournamentStandingsSkeleton } from "@/components/tournaments/TournamentSkeletons";
import { Button } from "@/components/ui/button";

interface Props {
  tournamentId: string;
  numRounds: number;
  currentRound: number;
}

/**
 * Results tab: shows the same standings table as the public Results page.
 * The inner Standings | Cross table switch was removed; the tab renders the
 * standings table directly.
 */
export function StandingsPanel({ tournamentId }: Props) {
  const gs = useServerFn(getOrganizerResultsSnapshot);

  const standingsQ = useQuery({
    queryKey: ["standings", "results", tournamentId],
    queryFn: () => gs({ data: { tournament_id: tournamentId } }),
    // Keep a running tournament's standings fresh, like the public page.
    refetchInterval: (q) => (q.state.data?.tournament.status === "running" ? 15_000 : false),
  });

  return (
    <CenterSection title="Results">
      <div className="space-y-3">
        {standingsQ.isLoading ? (
          <TournamentStandingsSkeleton />
        ) : standingsQ.error ? (
          <PanelError
            message="Couldn't load standings. Please try again."
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={standingsQ.isFetching}
                onClick={() => void standingsQ.refetch()}
              >
                Retry
              </Button>
            }
          />
        ) : standingsQ.data ? (
          <ResultsStandingsTable snapshot={standingsQ.data} />
        ) : null}
      </div>
    </CenterSection>
  );
}
