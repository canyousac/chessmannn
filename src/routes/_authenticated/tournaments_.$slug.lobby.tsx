/**
 * Online Tournament Lobby — the player's screen for an online tournament.
 *
 * Reached from the tournament page; `/tournaments` stays the single entry
 * point for everything tournament-related. Phase 5 only: connection,
 * eligibility, permission, join and withdraw. No board, no clocks, no games.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { OnlineTournamentLobby } from "@/components/online/OnlineTournamentLobby";
import { OnlineResultsPanel } from "@/components/online/OnlineResultsPanel";
import { getTournamentBySlug } from "@/services/tournament/tournaments.functions";

const DESCRIPTION =
  "Online tournament lobby: check your Lichess account, eligibility and join status, then join the tournament.";

export const Route = createFileRoute("/_authenticated/tournaments_/$slug/lobby")({
  head: ({ params }) => ({
    meta: [
      { title: `Online lobby — ${params.slug} — ChessManager` },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: `Online lobby — ${params.slug} — ChessManager` },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OnlineLobbyPage,
});

function OnlineLobbyPage() {
  const { slug } = Route.useParams();
  const getT = useServerFn(getTournamentBySlug);

  const tQuery = useQuery({
    queryKey: ["tournament", slug],
    queryFn: () => getT({ data: { slug } }),
  });
  const tournament = tQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate">{tournament?.name ?? "Online tournament"}</h1>
          <p className="type-footnote text-text-secondary">
            Everything you need before the first game.
          </p>
        </div>
        <Button size="sm" variant="outline" asChild>
          <Link to="/tournaments/$slug" params={{ slug }} search={{}}>
            Back to tournament
          </Link>
        </Button>
      </div>

      {tQuery.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : tournament ? (
        <>
          <OnlineTournamentLobby tournamentId={tournament.id} slug={slug} />
          <OnlineResultsPanel tournamentId={tournament.id} />
        </>
      ) : (
        <p className="type-footnote text-muted-foreground">
          We couldn&apos;t find this tournament.
        </p>
      )}
    </div>
  );
}
