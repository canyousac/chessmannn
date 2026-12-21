import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PlayoffPreview } from "@/services/final-results/playoff-preview";

/**
 * Playoff Qualification Preview (Phase 14.2). Presentational only — every
 * figure is provisional until the tournament completes.
 */
export function PlayoffPreviewView({
  preview,
  publicTable = false,
}: {
  preview: PlayoffPreview;
  publicTable?: boolean;
}) {
  const widths = [64, 240, 80, 144];
  const labels = ["Rank", "Projected Qualifier", "Score", "Status"];

  return (
    <section className="space-y-3 rounded border border-border bg-card p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 type-callout font-semibold tracking-tight">
            Playoff Preview
            <Badge variant={preview.locked ? "default" : "secondary"}>
              {preview.locked ? "QUALIFIED" : "PROVISIONAL"}
            </Badge>
          </h3>
          <p className="type-subheadline text-muted-foreground">
            {preview.locked
              ? "The tournament is complete — qualification is locked."
              : "This section is informational only. Everything shown is provisional."}
          </p>
        </div>
      </header>

      <dl className="grid gap-2 sm:grid-cols-3">
        <Fact label="Playoff" value={preview.playoff_name} />
        <Fact label="Playoff Type" value={preview.playoff_type_label} />
        <Fact label="Qualification Size" value={`Top ${preview.qualification_size} qualify`} />
        <Fact label="Current Cutoff" value={`Rank ${preview.cutoff_rank}`} />
        <Fact label="Playoff Status" value={preview.playoff_status} />
        <Fact label="Current Round" value={`${preview.current_round} of ${preview.total_rounds}`} />
        <Fact label="Rounds Remaining" value={String(preview.rounds_remaining)} />
        <Fact label="Last Updated" value={new Date(preview.last_updated).toLocaleString()} />
      </dl>

      <div className="rounded border border-border">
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
              {labels.slice(0, 3).map((label, index) => (
                <TableHead key={label}>{index === 0 ? "#" : label}</TableHead>
              ))}
              <TableHead className="w-36">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {preview.qualifiers.map((q, i) => (
              <TableRow key={q.player_id}>
                <TableCell className="font-medium">{i + 1}</TableCell>
                <TableCell className="font-medium">{q.name}</TableCell>
                <TableCell>{q.score}</TableCell>
                <TableCell>
                  <Badge variant={q.provisional ? "outline" : "secondary"}>
                    {q.provisional ? "PROVISIONAL" : "Qualified"}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
            {preview.qualifiers.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="type-subheadline text-muted-foreground">
                  No standings yet — qualifiers appear once results are recorded.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-muted/30 p-2">
      <dt className="type-caption-1 text-muted-foreground">{label}</dt>
      <dd className="type-subheadline font-medium">{value}</dd>
    </div>
  );
}
