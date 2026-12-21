/**
 * Online Tournaments, Phase 8 — Lichess results and standings, as synced.
 *
 * Presentation only. Lichess is authoritative; this panel shows the server
 * cache and can ask the server to refresh it (throttled server-side). It
 * opens no stream and never polls.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { outcomeLabel } from "@/lib/online/result-sync";
import { getOnlineResults, requestOnlineSync } from "@/services/online/resultSync.functions";

export function OnlineResultsPanel({ tournamentId }: { tournamentId: string }) {
  const qc = useQueryClient();
  const getResults = useServerFn(getOnlineResults);
  const sync = useServerFn(requestOnlineSync);
  const key = ["online-results", tournamentId];

  const results = useQuery({
    queryKey: key,
    queryFn: () => getResults({ data: { tournamentId } }),
  });

  const refresh = useMutation({
    mutationFn: () => sync({ data: { tournamentId } }),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  // One refresh request when the panel opens; the server skips it if fresh.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !results.data?.linked || results.data.resultsFinal) return;
    asked.current = true;
    refresh.mutate();
  }, [results.data, refresh]);

  if (results.isPending) return <Skeleton className="h-40 w-full" />;
  const view = results.data;
  if (!view?.linked) return null;

  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-card p-4"
      aria-labelledby="online-results"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="online-results" className="text-base font-semibold">
            Results from Lichess
          </h2>
          <p className="type-footnote text-text-secondary">
            {view.resultsFinal
              ? "Final — the tournament has finished on Lichess."
              : view.lastSyncedAt
                ? `Updated ${new Date(view.lastSyncedAt).toLocaleTimeString()}`
                : "Not synced yet."}
            {view.lastSyncError === "rate_limited"
              ? " Lichess asked us to slow down; retrying shortly."
              : ""}
          </p>
        </div>
        {!view.resultsFinal && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
          >
            {refresh.isPending ? "Refreshing…" : "Refresh"}
          </Button>
        )}
      </div>

      <div>
        <h3 className="mb-2 text-sm font-medium">Standings</h3>
        {view.standings.length === 0 ? (
          <p className="type-footnote text-muted-foreground">No standings yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">#</th>
                <th className="py-1 pr-2">Player</th>
                <th className="py-1 pr-2 text-right">
                  {view.format === "swiss" ? "Points" : "Score"}
                </th>
                {view.format === "swiss" && <th className="py-1 pr-2 text-right">Tie-break</th>}
                <th className="py-1 text-right">Perf</th>
              </tr>
            </thead>
            <tbody>
              {view.standings.map((s) => (
                <tr key={s.username} className="border-t border-border">
                  <td className="py-1 pr-2">{s.rank}</td>
                  <td className="py-1 pr-2">
                    <PlayerName username={s.username} displayName={s.displayName} />
                    {s.absent ? <span className="text-muted-foreground"> (absent)</span> : null}
                  </td>
                  <td className="py-1 pr-2 text-right tabular-nums">{s.score}</td>
                  {view.format === "swiss" && (
                    <td className="py-1 pr-2 text-right tabular-nums">{s.tieBreak ?? "—"}</td>
                  )}
                  <td className="py-1 text-right tabular-nums">{s.performance ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div>
        <h3 className="mb-2 text-sm font-medium">Games</h3>
        {view.games.length === 0 ? (
          <p className="type-footnote text-muted-foreground">No games yet.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {view.games.map((g) => (
              <li key={g.gameId} className="flex items-center justify-between gap-2 py-1">
                <span className="truncate">
                  {g.whitePlayer?.displayName ?? g.white ?? "?"} –{" "}
                  {g.blackPlayer?.displayName ?? g.black ?? "?"}
                </span>
                <a
                  className="tabular-nums underline-offset-2 hover:underline"
                  href={`https://lichess.org/${g.gameId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {outcomeLabel(g.outcome)}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Phase 9B: exact-id linked players show their ChessManager name; others say so. */
function PlayerName({ username, displayName }: { username: string; displayName: string | null }) {
  return (
    <span className="flex flex-col leading-tight">
      <span>{displayName ?? "Lichess player"}</span>
      <span className="type-footnote text-muted-foreground">
        {username} · {displayName ? "Lichess" : "Not linked"}
      </span>
    </span>
  );
}
