import { TournamentPageSkeleton } from "@/components/tournaments/TournamentSkeletons";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { DemoQueryProvider } from "@/components/onboarding/DemoQueryProvider";
import { SwitchedTournamentDashboard as TournamentDashboard } from "@/components/classic/ArtworkSwitch";
import { isDemoTournamentSlug } from "@/lib/onboarding/demo-tournament";

export const Route = createFileRoute("/_authenticated/tournaments/$slug")({
  pendingComponent: TournamentPageSkeleton,
  // Registration moved to the Registration Center. Check-in now lives inside
  // Players, so both historical spellings resolve to that single workspace.
  validateSearch: (search: Record<string, unknown>): { tab?: string } => {
    const tab = search["tab"];
    return typeof tab === "string" && tab !== "" ? { tab } : {};
  },
  beforeLoad: ({ params, search }) => {
    if (search.tab === "registration") {
      throw redirect({
        to: "/tournaments/$slug/registration",
        params: { slug: params.slug },
        search: { tab: "payments" as const },
      });
    }
    if (search.tab === "check-in" || search.tab === "checkin") {
      throw redirect({
        to: "/tournaments/$slug",
        params: { slug: params.slug },
        search: { tab: "players" },
      });
    }
    // Playoff and Final results tabs were removed from the admin UI; old
    // bookmarks land on Results instead of a blank page.
    if (search.tab === "playoff" || search.tab === "final-results") {
      throw redirect({
        to: "/tournaments/$slug",
        params: { slug: params.slug },
        search: { tab: "standings" },
      });
    }
  },

  head: ({ params }) => ({
    meta: [
      { title: `${params.slug} — ChessManager` },
      {
        name: "description",
        content: "Tournament players, rounds, results and tournament details.",
      },
      { property: "og:title", content: `${params.slug} — ChessManager` },
      {
        property: "og:description",
        content: "Tournament players, rounds, results and tournament details.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TournamentDashboardRoute,
});

/** The onboarding demo renders this same page from an isolated, read-only data source. */
function TournamentDashboardRoute() {
  const { slug } = Route.useParams();
  if (!isDemoTournamentSlug(slug)) return <TournamentDashboard />;
  return (
    <DemoQueryProvider>
      <TournamentDashboard />
    </DemoQueryProvider>
  );
}
