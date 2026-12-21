import { createFileRoute } from "@tanstack/react-router";
import { SwitchedTournamentsPage } from "@/components/classic/ArtworkSwitch";

export const Route = createFileRoute("/demo/")({
  head: () => ({
    meta: [
      { title: "Demo tournaments — ChessManager" },
      { name: "description", content: "Explore the ChessManager sample tournament workspace." },
      { property: "og:title", content: "Demo tournaments — ChessManager" },
      {
        property: "og:description",
        content: "Explore the ChessManager sample tournament workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SwitchedTournamentsPage,
});
