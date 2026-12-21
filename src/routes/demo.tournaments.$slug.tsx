import { createFileRoute, redirect } from "@tanstack/react-router";
import { SwitchedTournamentDashboard } from "@/components/classic/ArtworkSwitch";
import { DEMO_TOURNAMENT_NAME, DEMO_TOURNAMENT_SLUG } from "@/lib/onboarding/demo-tournament";

const TITLE = `${DEMO_TOURNAMENT_NAME} — Live demo — ChessManager`;
const DESCRIPTION =
  "A sample Swiss tournament in the real ChessManager workspace: players, check-in, rounds, pairings and standings.";

// Only the sample tournament exists here; any other slug lands on it.
export const Route = createFileRoute("/demo/tournaments/$slug")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } => {
    const tab = search["tab"];
    return typeof tab === "string" && tab !== "" ? { tab } : {};
  },
  beforeLoad: ({ params }) => {
    if (params.slug !== DEMO_TOURNAMENT_SLUG) {
      throw redirect({ to: "/demo/tournaments/$slug", params: { slug: DEMO_TOURNAMENT_SLUG } });
    }
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SwitchedTournamentDashboard,
});
