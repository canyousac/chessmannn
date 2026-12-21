/**
 * Player entry link for an online tournament. The organizer shares this URL;
 * sign-in is handled by the authenticated gate (which returns here afterwards).
 * The tournament is resolved server-side by slug; this screen only reuses the
 * existing Phase 5/6 lobby, join and game flow — no organizer controls.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Skeleton } from "@/components/ui/skeleton";
import { OnlineTournamentLobby } from "@/components/online/OnlineTournamentLobby";
import { getTournamentBySlug } from "@/services/tournament/tournaments.functions";

const DESCRIPTION =
  "Join this online chess tournament on ChessManager: sign in, connect Lichess and play from here.";

export const Route = createFileRoute("/_authenticated/tournaments_/$slug/play")({
  head: ({ params }) => ({
    meta: [
      { title: `Join online tournament — ${params.slug} — ChessManager` },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: `Join online tournament — ${params.slug} — ChessManager` },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlayerEntryPage,
});

function PlayerEntryPage() {
  const { slug } = Route.useParams();
  const getT = useServerFn(getTournamentBySlug);
  const tQuery = useQuery({
    queryKey: ["tournament", slug],
    queryFn: () => getT({ data: { slug } }),
  });
  const tournament = tQuery.data;

  if (tQuery.isPending) return <Skeleton className="h-48 w-full" />;
  if (!tournament) {
    return (
      <p className="type-footnote text-muted-foreground">We couldn&apos;t find this tournament.</p>
    );
  }
  if (tournament.mode !== "online") {
    return (
      <div className="space-y-3">
        <h1 className="truncate">{tournament.name}</h1>
        <p className="type-footnote text-muted-foreground">
          This tournament is played over the board, so there is nothing to join online.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate">{tournament.name}</h1>
          <p className="type-footnote text-text-secondary">
            Join and play this online tournament from ChessManager.
          </p>
        </div>
      </div>
      <OnlineTournamentLobby tournamentId={tournament.id} slug={slug} />
    </div>
  );
}
