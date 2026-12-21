import { createFileRoute, redirect } from "@tanstack/react-router";

const DESCRIPTION =
  "Edit tournament information, structure, venue and registration in ChessManager.";

export const Route = createFileRoute("/_authenticated/tournaments_/$slug/settings")({
  head: () => ({
    meta: [
      { title: "Tournament details — ChessManager" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Tournament details — ChessManager" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/tournaments/$slug", params, search: { tab: "details" }, replace: true });
  },
});
