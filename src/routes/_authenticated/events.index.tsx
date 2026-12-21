// Legacy organizer-facing Events list.
//
// Tournaments is now the single management entry point for standalone
// tournaments, events and event sections. This route is kept only as a
// compatibility redirect so old links and bookmarks keep working. Event
// detail (/events/$id) and the public event pages are untouched.

import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/events/")({
  beforeLoad: () => {
    throw redirect({ to: "/workspace/tournaments" });
  },
  component: () => null,
});
