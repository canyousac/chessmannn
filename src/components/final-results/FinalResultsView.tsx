import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { FinalResults } from "@/services/final-results/final-results.types";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";

/**
 * Presentational Final Results view (Phase 14.1, ADR-0019). Shared by the
 * organizer dashboard and the public tournament page. Pure props in, no data
 * fetching, no mutations.
 */
const INITIAL_ROWS = 10;

export function FinalResultsView({
  results,
  registrationNumbers,
  publicTable = false,
}: {
  results: FinalResults;
  /** player_id -> public registration number, from the snapshot projection. */
  registrationNumbers?: ReadonlyMap<string, string>;
  publicTable?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const labels = results.has_playoff
    ? ["Final Rank", "Player", "Standings Rank", "Score", "Playoff Exit"]
    : ["Final Rank", "Player", "Standings Rank", "Score"];
  const widths = results.has_playoff ? [96, 256, 128, 80, 176] : [96, 256, 128, 80];

  if (results.status === "pending" || results.status === "configuration_review") {
    const review = results.status === "configuration_review";
    return (
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Final Results</h2>
          <Badge variant={review ? "outline" : "secondary"}>
            {review ? "Playoff Configuration Under Review" : "Pending"}
          </Badge>
        </div>
        <p className="rounded-md border border-border bg-muted/40 p-3 type-subheadline text-muted-foreground">
          {results.pending_reason}
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight">Final Results</h2>
        <p className="type-subheadline text-muted-foreground">
          {results.has_playoff
            ? "Official finishing order after the playoff. Standings and tiebreaks are unchanged."
            : "No playoff was played — the final order is the tournament standings."}
        </p>
      </header>

      {results.has_playoff ? (
        <div className="grid gap-2 sm:grid-cols-3">
          <SummaryCard label="🏆 Champion" value={results.champion_name ?? "—"} highlight />
          <SummaryCard label="🥈 Runner-up" value={results.runner_up_name ?? "—"} />
          <SummaryCard
            label="Standings winner"
            value={results.standings_winner_name ?? "—"}
            muted
          />
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-3">
          <SummaryCard label="🏆 Champion" value={results.rows[0]?.name ?? "—"} highlight />
          <SummaryCard label="🥈 Runner-up" value={results.rows[1]?.name ?? "—"} />
          <SummaryCard label="🥉 Third place" value={results.rows[2]?.name ?? "—"} />
        </div>
      )}

      <div className="rounded border border-border bg-card">
        <Table className={publicTable ? "w-max min-w-full table-fixed" : undefined}>
          {publicTable && (
            <colgroup>
              {widths.map((width, index) => (
                <col key={labels[index]} style={{ width }} />
              ))}
            </colgroup>
          )}
          <TableHeader>
            <TableRow>
              {labels.map((label) => (
                <TableHead key={label}>{label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(showAll ? results.rows : results.rows.slice(0, INITIAL_ROWS)).map((r) => (
              <TableRow key={r.player_id} className={cn(r.is_champion && "bg-primary/5")}>
                <TableCell className="font-medium">{r.final_rank}</TableCell>
                <TableCell className="font-medium">
                  <span className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-2">
                      <PlayerAvatar name={r.name} playerId={r.player_id} className="size-7" />
                      {r.name}
                      {r.is_champion && <Badge>Champion</Badge>}
                      {r.is_runner_up && results.has_playoff && (
                        <Badge variant="secondary">Runner-up</Badge>
                      )}
                    </span>
                    {registrationNumbers?.get(r.player_id) && (
                      <span className="type-caption-1 tabular-nums text-muted-foreground">
                        {registrationNumbers.get(r.player_id)}
                      </span>
                    )}
                  </span>
                </TableCell>
                <TableCell>{r.standings_rank}</TableCell>
                <TableCell>{r.score}</TableCell>
                {results.has_playoff && (
                  <TableCell className="type-subheadline text-muted-foreground">
                    {r.qualified ? r.exit.label : "Did not qualify"}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {results.rows.length > INITIAL_ROWS && (
          <div className="flex items-center justify-between border-t border-border px-3 py-2">
            <p className="type-caption-1 text-muted-foreground">
              Showing {showAll ? results.rows.length : INITIAL_ROWS} of {results.rows.length}{" "}
              players
            </p>
            <Button variant="outline" size="sm" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show top 10" : "Show all results"}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function SummaryCard({
  label,
  value,
  highlight,
  muted,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-md border border-border bg-card p-3",
        highlight && "border-primary/40 bg-primary/10",
      )}
    >
      <p className="type-caption-1 text-muted-foreground">{label}</p>
      <p className={cn("type-subheadline font-semibold", muted && "font-medium")}>{value}</p>
    </div>
  );
}
