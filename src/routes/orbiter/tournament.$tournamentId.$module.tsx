import { createFileRoute, redirect } from "@tanstack/react-router";

import { getMyOrbiterWorkspace } from "@/services/academy/orbiter-workspace.functions";

/**
 * Legacy Arbiter tournament module screen -> canonical Tournament detail page.
 *
 * The old URL carries a tournament id; the canonical page is slug-addressed, so
 * the id is resolved through the caller's OWN workspace read (the same read the
 * canonical pages use). That read only ever contains tournaments this account
 * actually reaches, so an unrelated id cannot be translated here — it falls back
 * to the canonical Tournaments list, never to `/events`.
 *
 * The trailing `$module` segment is intentionally dropped: the canonical detail
 * page renders the permitted tabs itself.
 */
export const Route = createFileRoute("/orbiter/tournament/$tournamentId/$module")({
  beforeLoad: async ({ params }) => {
    let slug: string | null = null;
    try {
      const workspace = await getMyOrbiterWorkspace({ data: undefined });
      slug = workspace.tournaments.find((t) => t.id === params.tournamentId)?.slug ?? null;
    } catch {
      /* not signed in / no academy access: fall through to the canonical list */
    }
    if (slug) {
      throw redirect({ to: "/tournaments/$slug", params: { slug }, replace: true });
    }
    throw redirect({ to: "/workspace/tournaments", replace: true });
  },
});
