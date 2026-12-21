import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Legacy route. Tournaments is now the organization's landing page; the
 * dashboard surface was removed from navigation. Kept so existing bookmarks
 * and internal links keep working.
 */
export const Route = createFileRoute("/_authenticated/dashboard")({
  beforeLoad: () => {
    throw redirect({ to: "/workspace/tournaments" });
  },
});
