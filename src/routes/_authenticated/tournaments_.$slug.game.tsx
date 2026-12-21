/**
 * Online Tournaments, Phase 6 — the live game screen (proof of concept).
 *
 * Reached from the online lobby once the player has joined. The tournament is
 * resolved by slug; the Lichess game itself is resolved server-side from the
 * player's own account, so no game id ever travels in a link.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LiveGamePanel } from "@/components/online/LiveGamePanel";
import { GAME_LABELS } from "@/lib/online/board";
import { getTournamentBySlug } from "@/services/tournament/tournaments.functions";

const DESCRIPTION =
  "Play your online tournament game on ChessManager: live board, clocks, resign and draw, with Lichess as the chess server.";

export const Route = createFileRoute("/_authenticated/tournaments_/$slug/game")({
  head: ({ params }) => ({
    meta: [
      { title: `Live game — ${params.slug} — ChessManager` },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: `Live game — ${params.slug} — ChessManager` },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LiveGamePage,
});

function LiveGamePage() {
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
          <h1 className="truncate">{tournament?.name ?? GAME_LABELS.title}</h1>
          <p className="type-footnote text-text-secondary">
            {GAME_LABELS.title}
            {tournament?.current_round ? ` · ${GAME_LABELS.round} ${tournament.current_round}` : ""}
          </p>
        </div>
        <Button size="sm" variant="outline" asChild>
          <Link to="/tournaments/$slug/lobby" params={{ slug }}>
            {GAME_LABELS.backToLobby}
          </Link>
        </Button>
      </div>

      {tQuery.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : tournament ? (
        <LiveGamePanel
          tournamentId={tournament.id}
          tournamentName={tournament.name}
          currentRound={tournament.current_round}
          slug={slug}
        />
      ) : (
        <p className="type-footnote text-muted-foreground">
          We couldn&apos;t find this tournament.
        </p>
      )}
    </div>
  );
}
