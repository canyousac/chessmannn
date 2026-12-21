// Legacy organization-level Registration Center route.
//
// Registration is contextual to a tournament, so this route is no longer part of
// the global navigation. It is kept as a compatibility redirect so old links and
// bookmarks land on the Tournaments page instead of a 404.

import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/registration-center")({
  beforeLoad: () => {
    throw redirect({ to: "/workspace/tournaments" });
  },
  component: () => null,
});
