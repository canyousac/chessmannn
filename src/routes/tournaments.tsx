import { createFileRoute } from "@tanstack/react-router";
import { TournamentDiscoveryPage } from "@/components/public/TournamentDiscoveryPage";

export const Route = createFileRoute("/tournaments")({
  head: () => ({
    meta: [
      { title: "Discover Chess Tournaments and Events — ChessManager" },
      {
        name: "description",
        content:
          "Find approved chess tournaments and multi-tournament events hosted by ChessManager academies.",
      },
      { property: "og:title", content: "Discover Chess Tournaments and Events — ChessManager" },
      {
        property: "og:description",
        content:
          "Find approved chess tournaments and multi-tournament events hosted by ChessManager academies.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TournamentDiscoveryPage,
});
