import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import { PublicOfflineState } from "@/components/public/PublicOfflineState";
import { publicTournamentQueryOptions } from "@/services/public/public.queries";
import { PublicTournamentSkeleton } from "@/components/public/PublicTournamentSkeleton";

/**
 * Public, read-only tournament surface. Top-level (never under
 * `_authenticated/`) so shared links work for spectators, and SSR-rendered so
 * the metadata below is crawlable. No administrative actions live here.
 */
export const Route = createFileRoute("/t/$slug")({
  loader: async ({ context, params }) => {
    try {
      return await context.queryClient.ensureQueryData(publicTournamentQueryOptions(params.slug));
    } catch (error) {
      // Unknown slug, unpublished tournament, or invalid slug shape: all are
      // 404s to a spectator — never leak whether the tournament exists.
      const message = error instanceof Error ? error.message : "";
      if (/No public tournament found|Invalid tournament slug/i.test(message)) throw notFound();
      throw error;
    }
  },
  head: ({ loaderData }) => {
    if (loaderData?.state === "offline") {
      return {
        meta: [
          { title: "Tournament page offline — ChessManager" },
          {
            name: "description",
            content: "This tournament page is currently offline.",
          },
          { name: "robots", content: "noindex" },
        ],
      };
    }
    if (!loaderData) {
      return {
        meta: [
          { title: "Tournament unavailable — ChessManager" },
          { name: "robots", content: "noindex" },
        ],
      };
    }
    const { snapshot } = loaderData;
    const t = snapshot.tournament;
    const title = `${t.name} — Live Standings & Pairings`;
    const description = `${t.name}: ${snapshot.players.length} players, ${t.num_rounds} rounds. Live pairings, results, standings and cross table.`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  errorComponent: ({ error }) => (
    <div className="public-ui bg-background text-foreground flex min-h-screen flex-col">
      <PublicResultsHeader />
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
        <div role="alert" className="text-center">
          <h1 className="text-xl font-medium">Tournament unavailable</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            {error instanceof Error ? error.message : "Please try again."}
          </p>
        </div>
      </main>
    </div>
  ),
  notFoundComponent: () => (
    <div className="public-ui bg-background text-foreground flex min-h-screen flex-col">
      <PublicResultsHeader />
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
        <div className="text-center">
          <h1 className="text-xl font-medium">Tournament not found</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            This tournament does not exist or is not published publicly.
          </p>
        </div>
      </main>
    </div>
  ),
  pendingMs: 150,
  pendingComponent: PublicTournamentSkeleton,
  component: PublicTournamentShell,
});

/**
 * Offline tournaments stop here: the shared offline surface renders instead of
 * the normal public layout, so no child tab ever mounts without data.
 */
function PublicTournamentShell() {
  const result = Route.useLoaderData();
  if (result.state === "offline") return <PublicOfflineState entity="tournament" />;
  return <Outlet />;
}
