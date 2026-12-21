import { TournamentListPendingSkeleton } from "@/components/common/RoutePendingSkeleton";
import { createFileRoute } from "@tanstack/react-router";
import { SwitchedTournamentsPage } from "@/components/classic/ArtworkSwitch";

export const Route = createFileRoute("/_authenticated/workspace/tournaments/")({
  pendingComponent: TournamentListPendingSkeleton,
  head: () => ({
    meta: [
      { title: "Tournaments — ChessManager" },
      {
        name: "description",
        content: "Create and manage chess tournaments, optionally grouped into events.",
      },
      { property: "og:title", content: "Tournaments — ChessManager" },
      {
        property: "og:description",
        content: "Create and manage chess tournaments, optionally grouped into events.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SwitchedTournamentsPage,
});
