// Online Tournaments, Phase 5 — organizer readiness.
//
// Two clearly separated groups, because they count different things:
//   Tournament registration → the real roster count
//   Online participants     → only players who opened the lobby while signed in
//
// Roster entries are not linked to login accounts in the current data model,
// so lobby figures are never presented as whole-roster readiness.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { CenterSection, CenterStat } from "@/components/registration/center/CenterSection";
import { Skeleton } from "@/components/ui/skeleton";
import {
  PARTICIPANT_STAGE_LABELS,
  PARTICIPANT_STAGES,
  READINESS_LABELS,
} from "@/lib/online/participation";
import { getOnlineReadiness } from "@/services/online/onlineLobby.functions";
import { getParticipantLifecycle } from "@/services/online/participantLifecycle.functions";

export function OnlineReadinessCard({ tournamentId }: { tournamentId: string }) {
  const load = useServerFn(getOnlineReadiness);
  const query = useQuery({
    queryKey: ["online-readiness", tournamentId],
    queryFn: () => load({ data: { tournamentId } }),
  });

  if (query.isPending) {
    return (
      <CenterSection title="Online readiness">
        <Skeleton className="h-20 w-full" />
      </CenterSection>
    );
  }

  // Organizer-only: the server returns 403 for a participant, and the card
  // simply does not render for them.
  if (query.isError) return null;

  const view = query.data;
  if (!view || !view.online) return null;

  return (
    <CenterSection title="Online readiness" description={view.rosterLinked ? undefined : view.note}>
      <div className="space-y-4">
        <div>
          <span className="text-muted-foreground type-caption-1 tracking-wide uppercase">
            {READINESS_LABELS.registrationGroup}
          </span>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <CenterStat label={READINESS_LABELS.registered} value={view.registered} />
          </div>
        </div>
        <div>
          <span className="text-muted-foreground type-caption-1 tracking-wide uppercase">
            {READINESS_LABELS.lobbyGroup}
          </span>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <CenterStat label={READINESS_LABELS.lichessLinked} value={view.lichessLinked} />
            <CenterStat label={READINESS_LABELS.eligible} value={view.eligible} />
            <CenterStat label={READINESS_LABELS.joined} value={view.joined} />
          </div>
        </div>
        <ParticipantLifecycleList tournamentId={tournamentId} />
      </div>
    </CenterSection>
  );
}

/** Phase 9C — every player on one pipeline, furthest stage reached. */
function ParticipantLifecycleList({ tournamentId }: { tournamentId: string }) {
  const load = useServerFn(getParticipantLifecycle);
  const query = useQuery({
    queryKey: ["online-participant-lifecycle", tournamentId],
    queryFn: () => load({ data: { tournamentId } }),
  });
  if (query.isPending) return <Skeleton className="h-24 w-full" />;
  if (query.isError || !query.data) return null;
  const { rows, lastSyncedAt } = query.data;
  const counts = PARTICIPANT_STAGES.map((stage) => ({
    stage,
    n: rows.filter((r) => PARTICIPANT_STAGES.indexOf(r.stage) >= PARTICIPANT_STAGES.indexOf(stage))
      .length,
  }));

  return (
    <div>
      <span className="text-muted-foreground type-caption-1 tracking-wide uppercase">
        Player progress
      </span>
      <ol className="mt-2 flex flex-wrap items-center gap-1 type-footnote">
        {counts.map(({ stage, n }, i) => (
          <li key={stage} className="flex items-center gap-1">
            {i > 0 && (
              <span aria-hidden className="text-muted-foreground">
                →
              </span>
            )}
            <span className="rounded-md border border-border px-2 py-0.5">
              {PARTICIPANT_STAGE_LABELS[stage]} <span className="tabular-nums">{n}</span>
            </span>
          </li>
        ))}
      </ol>
      {rows.length === 0 ? (
        <p className="mt-2 type-footnote text-muted-foreground">No players yet.</p>
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="py-1 pr-2">Player</th>
              <th className="py-1 pr-2">Stage</th>
              <th className="py-1 text-right">Games</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-border">
                <td className="py-1 pr-2">
                  <span className="flex flex-col leading-tight">
                    <span>{r.name}</span>
                    <span className="type-footnote text-muted-foreground">
                      {r.lichessUsername
                        ? `${r.lichessUsername} · Lichess`
                        : "Lichess not connected"}
                    </span>
                  </span>
                </td>
                <td className="py-1 pr-2">{PARTICIPANT_STAGE_LABELS[r.stage]}</td>
                <td className="py-1 text-right tabular-nums">{r.gamesCompleted}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2 type-footnote text-muted-foreground">
        Playing and games come from the last results update
        {lastSyncedAt ? ` (${new Date(lastSyncedAt).toLocaleTimeString()})` : ""}.
      </p>
    </div>
  );
}
