/**
 * "Tournaments I'm playing in" — the participant's own entry point.
 *
 * Separate from the academy-scoped organizer list: it is built from the
 * caller's participant links, so a player invited by another academy still
 * finds their tournament and its lobby. Read-only, no management controls.
 */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { listMyPlayingTournaments } from "@/services/online/participantAccess.functions";

export function PlayingInList() {
  const listPlaying = useServerFn(listMyPlayingTournaments);
  const query = useQuery({
    queryKey: ["tournaments", "playing-in"],
    queryFn: () => listPlaying(),
  });

  const rows = query.data ?? [];
  if (query.isPending || rows.length === 0) return null;

  return (
    <section className="mb-5 rounded-lg border border-border p-3" aria-label="Playing in">
      <h2 className="mb-2 type-subheadline text-text-secondary">Tournaments I&apos;m playing in</h2>
      <ul className="space-y-1">
        {rows.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-3">
            <Link
              to="/tournaments/$slug"
              params={{ slug: t.slug }}
              search={{}}
              className="truncate type-subheadline hover:underline"
            >
              {t.name}
            </Link>
            {t.mode === "online" ? (
              <Link
                to="/tournaments/$slug/lobby"
                params={{ slug: t.slug }}
                className="shrink-0 type-footnote text-text-secondary hover:underline"
              >
                Lobby
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
