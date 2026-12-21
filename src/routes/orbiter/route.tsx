import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Legacy `/orbiter/*` compatibility layer.
 *
 * The Arbiter workspace was folded into the canonical `_authenticated`
 * Tournaments/Events workspace: there is ONE Tournaments list, ONE Tournament
 * detail page and ONE Event detail page, with permission-aware controls.
 *
 * Nothing renders Arbiter UI here any more. These routes exist purely so old
 * bookmarks, notification links and mobile shortcuts keep resolving — each child
 * redirects to its canonical page, preserving the slug/id it was given.
 */
export const Route = createFileRoute("/orbiter")({
  ssr: false,
  component: LegacyOrbiterOutlet,
});

function LegacyOrbiterOutlet() {
  return <Outlet />;
}
