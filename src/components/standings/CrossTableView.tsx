import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PanelEmpty } from "@/components/common/PanelStates";
import type { CrossTable } from "@/services/crosstable/crossTable.functions";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";

interface Props {
  data: CrossTable;
}

export function CrossTableView({ data }: Props) {
  if (data.rows.length === 0) {
    return (
      <PanelEmpty
        title="No cross-table data yet."
        description="Results recorded in the Rounds tab appear here as they are entered."
      />
    );
  }
  return (
    <div className="space-y-3">
      <p className="type-caption-1 text-text-secondary tabular-nums">
        {data.rounds.length} round{data.rounds.length === 1 ? "" : "s"} shown
      </p>
      <div className="overflow-x-auto rounded-lg border border-hairline bg-surface-1">
        <Table>
          <TableHeader>
            <TableRow className="border-hairline hover:bg-transparent">
              <TableHead className="w-64">Player</TableHead>
              <TableHead className="w-16 text-right">Rating</TableHead>
              {data.rounds.map((rn) => (
                <TableHead key={rn} className="min-w-24 text-center">
                  R{rn}
                </TableHead>
              ))}
              <TableHead className="w-16 text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.map((row) => (
              <TableRow key={row.player_id} className="border-hairline">
                <TableCell className="font-medium">
                  <span className="flex min-w-0 items-center gap-2">
                    <PlayerAvatar name={row.name} playerId={row.player_id} className="size-7" />
                    <span className="min-w-0 truncate">{row.name}</span>
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums text-text-secondary">
                  {row.rating}
                </TableCell>
                {row.cells.map((c) => (
                  <TableCell key={c.round_number} className="text-center tabular-nums">
                    {c.pending ? (
                      <span className="text-muted-foreground">—</span>
                    ) : c.is_bye ? (
                      <span title="Bye">BYE</span>
                    ) : (
                      <span
                        className={
                          c.color === "W" ? "font-medium" : "font-medium text-muted-foreground"
                        }
                        title={
                          c.opponent_name
                            ? `${c.color === "W" ? "vs" : "vs"} ${c.opponent_name}`
                            : undefined
                        }
                      >
                        {c.symbol}
                        <span className="ml-0.5 type-caption-2 uppercase text-muted-foreground">
                          {c.color?.toLowerCase() ?? ""}
                        </span>
                      </span>
                    )}
                    <div className="type-caption-2 text-muted-foreground tabular-nums">
                      {fmt(c.running)}
                    </div>
                  </TableCell>
                ))}
                <TableCell className="text-right font-medium tabular-nums">
                  {fmt(row.score)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="type-caption-1 leading-relaxed text-text-secondary">
        Each cell shows the result symbol with colour played and the running score. Pending games
        show as —.
      </p>
    </div>
  );
}

function fmt(n: number): string {
  if (n === Math.floor(n)) return String(n);
  return n.toFixed(1);
}
