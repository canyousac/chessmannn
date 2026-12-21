import { createFileRoute } from "@tanstack/react-router";
import { TournamentDiscoveryPage } from "@/components/public/TournamentDiscoveryPage";

export const Route = createFileRoute("/tournaments")({
  head: () => ({
    meta: [
      { title: "Discover Chess Tournaments — ChessManager" },
      {
        name: "description",
        content: "Find live and upcoming chess tournaments hosted by ChessManager academies.",
      },
      { property: "og:title", content: "Discover Chess Tournaments — ChessManager" },
      {
        property: "og:description",
        content: "Find live and upcoming chess tournaments hosted by ChessManager academies.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TournamentDiscoveryPage,
});
