import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Legacy Arbiter Event screen -> canonical Event detail page, same event id.
 *
 * Never redirects to the `/events` management list: the canonical Event detail
 * page is the single Event UI, and access is re-checked there and server-side.
 */
export const Route = createFileRoute("/orbiter/event/$eventId")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/events/$id",
      params: { id: params.eventId },
      replace: true,
    });
  },
});
