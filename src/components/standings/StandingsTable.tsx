import { useMemo, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PanelEmpty } from "@/components/common/PanelStates";
import type { StandingsResult } from "@/services/standings/standings.types";
import { EXTENDED_TIEBREAK_LABELS } from "@/services/standings/standings.types";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";

interface Props {
  data: StandingsResult;
  currentRound: number;
  maxRound: number;
  onThroughRoundChange: (round: number) => void;
}

type SortKey = "rank" | "name" | "rating" | "score" | "wins" | "draws" | "losses" | string;

export function StandingsTable({ data, currentRound, maxRound, onThroughRoundChange }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>("rank");
  const [asc, setAsc] = useState(true);

  const tbKeys = data.tiebreakOrder;
  const rows = useMemo(() => {
    const rs = [...data.rows];
    rs.sort((a, b) => {
      let va: number | string;
      let vb: number | string;
      if (sortKey === "rank") {
        va = a.rank;
        vb = b.rank;
      } else if (sortKey === "name") {
        va = a.name.toLowerCase();
        vb = b.name.toLowerCase();
      } else if (sortKey === "rating") {
        va = a.rating;
        vb = b.rating;
      } else if (sortKey === "score") {
        va = a.score;
        vb = b.score;
      } else if (sortKey === "wins") {
        va = a.wins;
        vb = b.wins;
      } else if (sortKey === "draws") {
        va = a.draws;
        vb = b.draws;
      } else if (sortKey === "losses") {
        va = a.losses;
        vb = b.losses;
      } else {
        va = a.tiebreaks[sortKey as keyof typeof a.tiebreaks] ?? 0;
        vb = b.tiebreaks[sortKey as keyof typeof b.tiebreaks] ?? 0;
      }
      if (va < vb) return asc ? -1 : 1;
      if (va > vb) return asc ? 1 : -1;
      return 0;
    });
    return rs;
  }, [data.rows, sortKey, asc]);

  const toggle = (k: SortKey) => {
    if (k === sortKey) setAsc((v) => !v);
    else {
      setSortKey(k);
      setAsc(k === "rank" || k === "name");
    }
  };

  if (rows.length === 0) {
    return (
      <PanelEmpty
        title="No players enrolled yet."
        description="Enrol players from the Players tab; standings appear once results are recorded."
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 type-caption-1 text-text-secondary tabular-nums">
          {data.roundsCounted} scored round{data.roundsCounted === 1 ? "" : "s"} counted
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <label
            htmlFor="standings-through-round"
            className="type-caption-1 font-medium text-text-secondary"
          >
            Through round
          </label>
          <Select
            value={String(currentRound)}
            onValueChange={(v) => onThroughRoundChange(Number(v))}
          >
            <SelectTrigger
              id="standings-through-round"
              className="h-9 w-24 bg-surface-2 type-footnote"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">All</SelectItem>
              {Array.from({ length: maxRound }, (_, i) => i + 1).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  R{n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-hairline bg-surface-1">
        <Table>
          <TableHeader>
            <TableRow className="border-hairline hover:bg-transparent">
              <SortableHead
                label="#"
                onClick={() => toggle("rank")}
                active={sortKey === "rank"}
                asc={asc}
                className="w-12"
              />
              <SortableHead
                label="Player"
                onClick={() => toggle("name")}
                active={sortKey === "name"}
                asc={asc}
              />
              <SortableHead
                label="Rating"
                onClick={() => toggle("rating")}
                active={sortKey === "rating"}
                asc={asc}
                className="w-20"
              />
              <SortableHead
                label="Score"
                onClick={() => toggle("score")}
                active={sortKey === "score"}
                asc={asc}
                className="w-20"
              />
              <SortableHead
                label="W"
                onClick={() => toggle("wins")}
                active={sortKey === "wins"}
                asc={asc}
                className="w-12"
              />
              <SortableHead
                label="D"
                onClick={() => toggle("draws")}
                active={sortKey === "draws"}
                asc={asc}
                className="w-12"
              />
              <SortableHead
                label="L"
                onClick={() => toggle("losses")}
                active={sortKey === "losses"}
                asc={asc}
                className="w-12"
              />
              {tbKeys.map((k) => (
                <SortableHead
                  key={k}
                  label={EXTENDED_TIEBREAK_LABELS[k]}
                  onClick={() => toggle(k)}
                  active={sortKey === k}
                  asc={asc}
                  className="w-24"
                />
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow
                key={r.player_id}
                className="border-hairline transition-colors hover:bg-accent/30"
              >
                <TableCell className="font-normal tabular-nums">{r.rank}</TableCell>
                <TableCell className="font-medium">
                  <span className="flex min-w-0 items-center gap-2">
                    <PlayerAvatar name={r.name} playerId={r.player_id} className="size-7" />
                    <span className="min-w-0 truncate">{r.name}</span>
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums text-text-secondary">
                  {r.rating}
                </TableCell>
                <TableCell className="font-medium tabular-nums">{fmt(r.score)}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{r.wins}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{r.draws}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{r.losses}</TableCell>
                {tbKeys.map((k) => (
                  <TableCell key={k} className="tabular-nums text-muted-foreground">
                    {fmt(r.tiebreaks[k] ?? 0)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {tbKeys.length === 0 && (
        <p className="type-caption-1 leading-relaxed text-muted-foreground">
          No tiebreaks configured. Add tiebreaks in settings to break ties beyond raw score.
        </p>
      )}
    </div>
  );
}

function SortableHead({
  label,
  onClick,
  active,
  asc,
  className,
}: {
  label: string;
  onClick: () => void;
  active: boolean;
  asc: boolean;
  className?: string;
}) {
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={onClick}
        className="-mx-1.5 inline-flex min-h-[2.75rem] items-center gap-1 rounded px-1.5 text-left transition-colors hover:text-foreground sm:min-h-8"
      >
        <span className={active ? "font-medium text-foreground" : undefined}>{label}</span>
        {active && (
          <span aria-hidden className="type-caption-2 leading-none text-text-secondary">
            {asc ? "▲" : "▼"}
          </span>
        )}
      </button>
    </TableHead>
  );
}

function fmt(n: number): string {
  if (n === Math.floor(n)) return String(n);
  return n.toFixed(1);
}
