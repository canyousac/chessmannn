import { createFileRoute, redirect } from "@tanstack/react-router";

const DESCRIPTION = "Edit event information, venue, dates and registration in ChessManager.";

export const Route = createFileRoute("/_authenticated/events_/$id/settings")({
  head: () => ({
    meta: [
      { title: "Event details — ChessManager" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Event details — ChessManager" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/events/$id", params, search: { tab: "details" }, replace: true });
  },
});
