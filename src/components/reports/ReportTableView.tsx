import { useState } from "react";
import { Pin } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { isPlayerCell, type ReportTable } from "@/lib/reports/tournament-reports";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ReportColumn } from "@/lib/reports/tournament-reports";
import { useIsMobile } from "@/hooks/use-mobile";
import { useScrollEdges } from "@/hooks/useScrollEdges";
import { ScrollEdgeFades } from "@/components/common/ScrollEdgeFades";
import type { PublicPairing, PublicRound } from "@/services/public/public.types";
import { GameResultDialog } from "@/components/reports/GameResultDialog";
import {
  PlayerMatchesDialog,
  type PlayerMatchesSelection,
} from "@/components/reports/PlayerMatchesDialog";
import goldMedal from "@/assets/medals/gold.png";
import silverMedal from "@/assets/medals/silver.png";
import bronzeMedal from "@/assets/medals/bronze.png";

const MEDAL_IMAGES: Record<"gold" | "silver" | "bronze", string> = {
  gold: goldMedal,
  silver: silverMedal,
  bronze: bronzeMedal,
};

function PlacementMedal({
  medal,
  className,
}: {
  medal: "gold" | "silver" | "bronze";
  className?: string;
}) {
  return (
    <img
      src={MEDAL_IMAGES[medal]}
      alt=""
      width={16}
      height={16}
      className={`report-medal size-4 shrink-0 ${className ?? ""}`}
    />
  );
}

function LiveBoardMark() {
  return (
    <span
      aria-hidden="true"
      className="grid size-4 grid-cols-2 overflow-hidden rounded-[2px] border border-current"
    >
      <span className="bg-current" />
      <span className="opacity-0" />
      <span className="opacity-0" />
      <span className="bg-current" />
    </span>
  );
}

function standingsResultColor(cell: string | number | object): string | undefined {
  if (typeof cell !== "string") return undefined;
  if (cell === "BYE" || cell.startsWith("1") || cell.startsWith("F+")) {
    return "font-semibold text-success";
  }
  if (cell.startsWith("0") || cell.startsWith("F−")) {
    return "font-semibold text-destructive";
  }
  return "text-muted-foreground";
}

interface Props {
  table: ReportTable;
  /** Rows rendered before the "show all" control appears. */
  initialRows?: number;
  showTitle?: boolean;
  className?: string;
  /** Enables consistent header resizing on visitor-facing report tables. */
  publicTable?: boolean;
  /** Published rounds enable game detail on the public standings; omitted for print. */
  rounds?: PublicRound[];
  /** Optional browser-local spectator pins; leave absent for print and other reports. */
  pinnedPlayerIds?: ReadonlySet<string>;
  onTogglePlayerPin?: (playerId: string) => void;
}

function TiebreakLabel({ column }: { column: ReportColumn }) {
  const [open, setOpen] = useState(false);
  if (!column.fullLabel) return <>{column.label}</>;

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto min-h-6 rounded px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
          aria-label={`${column.label}: ${column.fullLabel}`}
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          {column.label}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{column.fullLabel}</TooltipContent>
    </Tooltip>
  );
}

function defaultStandingsColumnWidth(column: ReportColumn, compactMobile: boolean): number {
  if (column.key === "rank") return compactMobile ? 52 : 56;
  if (column.key === "name") return compactMobile ? 176 : 256;
  if (column.key === "score") return compactMobile ? 56 : 64;
  if (column.key === "tb") return 72;
  if (/^r\d+$/.test(column.key)) return 56;
  if (column.key === "rating") return 64;
  if (["wins", "draws", "losses"].includes(column.key)) return 44;
  return 64;
}

/**
 * Single renderer for every report model. Used by the public view and the
 * print view, so a report is authored once (ADR-0014).
 */
export function ReportTableView({
  table,
  initialRows = 100,
  showTitle = true,
  className,
  publicTable = false,
  rounds,
  pinnedPlayerIds,
  onTogglePlayerPin,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [selectedGame, setSelectedGame] = useState<{
    round: number;
    pairing: PublicPairing;
  } | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<PlayerMatchesSelection | null>(null);
  const compactStandings = table.id === "standings";
  const isMobile = useIsMobile();
  const compactMobileStandings = compactStandings && isMobile;
  const columnWidths = table.columns.map((column) =>
    defaultStandingsColumnWidth(column, compactMobileStandings),
  );
  const truncated = !expanded && table.rows.length > initialRows;
  const rows = truncated ? table.rows.slice(0, initialRows) : table.rows;
  const fixedLayout = compactStandings || publicTable;
  const {
    ref: scrollRef,
    edges: scrollEdges,
    measure: measureScrollEdges,
  } = useScrollEdges<HTMLDivElement>([compactStandings, columnWidths.join(",")]);
  return (
    <TooltipProvider delayDuration={150}>
      <section className={cn("report-table space-y-3", className)}>
        {showTitle && (
          <header className="space-y-0.5">
            <h2 className="text-2xl font-bold tracking-tight text-foreground">{table.title}</h2>
            <p className="text-sm text-muted-foreground">{table.subtitle}</p>
          </header>
        )}

        {table.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to show yet.</p>
        ) : (
          <div className="relative">
            <div
              ref={scrollRef}
              onScroll={measureScrollEdges}
              data-standings-scroller={compactStandings ? "true" : undefined}
              className="overflow-x-auto rounded-lg border border-border bg-card"
            >
              <table
                className={cn(
                  "w-full border-collapse text-sm",
                  fixedLayout && "w-max min-w-full table-fixed",
                )}
              >
                {fixedLayout && (
                  <colgroup>
                    {table.columns.map((column, index) => (
                      <col key={column.key} style={{ width: columnWidths[index] }} />
                    ))}
                  </colgroup>
                )}
                <thead>
                  <tr className={cn("border-b border-border", compactStandings && "bg-muted/70")}>
                    {table.columns.map((col) => (
                      <th
                        key={col.key}
                        scope="col"
                        className={cn(
                          "whitespace-nowrap px-4 py-2.5 text-[13px] font-semibold text-muted-foreground",
                          compactStandings &&
                            (col.key === "name"
                              ? "px-3 py-2 text-[11px] text-left"
                              : "px-2 py-2 text-[11px] text-center"),
                          compactStandings &&
                            col.key === "rank" &&
                            "sticky left-0 z-30 bg-muted print:static",
                          !compactStandings &&
                            (col.align === "right"
                              ? "text-right"
                              : col.align === "center"
                                ? "text-center"
                                : "text-left"),
                        )}
                      >
                        <TiebreakLabel column={col} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr
                      key={i}
                      className={cn(
                        "border-t border-border/60",
                        compactStandings && "odd:bg-muted/20",
                      )}
                    >
                      {row.map((cell, j) => {
                        const col = table.columns[j];
                        const round =
                          compactStandings && rounds && /^r\d+$/.test(col?.key ?? "")
                            ? rounds.find((r) => r.round_number === Number(col?.key.slice(1)))
                            : undefined;
                        const playerId = isPlayerCell(row[1]) ? row[1].playerId : null;
                        const pairing = round?.pairings.find(
                          (p) =>
                            playerId &&
                            (p.white_player_id === playerId || p.black_player_id === playerId),
                        );
                        const isLiveGame =
                          round?.status === "in_progress" && pairing?.result_code === null;
                        return (
                          <td
                            key={j}
                            className={cn(
                              "px-4 py-2.5 align-middle",
                              compactStandings &&
                                (isPlayerCell(cell)
                                  ? "px-3 py-2.5 text-left"
                                  : "px-2 py-2.5 text-center"),
                              compactStandings &&
                                col?.key === "rank" &&
                                "sticky left-0 z-20 bg-card print:static",
                              col?.numeric && "tabular-nums",
                              !compactStandings &&
                                (col?.align === "right"
                                  ? "text-right"
                                  : col?.align === "center"
                                    ? "text-center"
                                    : "text-left"),
                              (col?.key === "score" || col?.key === "rank") &&
                                "font-semibold text-foreground",
                              compactStandings &&
                                col?.key === "tb" &&
                                "border-r border-border font-semibold",
                              compactStandings &&
                                /^r\d+$/.test(col?.key ?? "") &&
                                standingsResultColor(cell),
                            )}
                          >
                            {round &&
                            pairing &&
                            !isPlayerCell(cell) &&
                            (cell !== "" || isLiveGame) ? (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="no-print h-8 min-w-8 px-1 font-semibold text-inherit hover:bg-transparent hover:text-inherit active:bg-transparent"

                                  aria-label={`Round ${round.round_number}: ${pairing.white_name ?? "Player"} versus ${pairing.is_bye ? "bye" : (pairing.black_name ?? "Player")}, ${isLiveGame ? "game in progress" : String(cell)}`}
                                  onClick={() =>
                                    setSelectedGame({ round: round.round_number, pairing })
                                  }
                                >
                                  {isLiveGame ? <LiveBoardMark /> : cell}
                                </Button>
                                <span className="hidden print:inline">
                                  {isLiveGame ? "" : cell}
                                </span>
                              </>
                            ) : isPlayerCell(cell) ? (
                              <>
                                {compactStandings && rounds && cell.playerId ? (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="no-print h-auto min-h-8 w-full justify-start rounded px-1 py-0.5 text-left hover:bg-muted/60"
                                    aria-label={`${cell.primary}: view all matches`}
                                    onClick={() =>
                                      setSelectedPlayer({
                                        name: cell.primary,
                                        playerId: cell.playerId ?? "",
                                        registrationNumber: cell.secondary,
                                      })
                                    }
                                  >
                                    <span className="flex min-w-0 w-full items-center justify-start gap-2">
                                      <PlayerAvatar
                                        name={cell.primary}
                                        playerId={cell.playerId}
                                        className="size-7 shrink-0"
                                      />
                                      <span className="flex min-w-0 flex-col items-start">
                                        <span className="flex min-w-0 items-center gap-1.5">
                                          <span
                                            data-report-player-name
                                            className="min-w-0 break-words font-semibold text-foreground [overflow-wrap:anywhere]"
                                          >
                                            {cell.primary}
                                          </span>
                                          {cell.playerId && pinnedPlayerIds?.has(cell.playerId) && (
                                            <Pin
                                              aria-label="Pinned"
                                              className="no-print size-3.5 shrink-0 text-primary"
                                              fill="currentColor"
                                            />
                                          )}
                                        </span>
                                        {cell.secondary && (
                                          <span className="text-xs tabular-nums text-muted-foreground">
                                            {cell.secondary}
                                          </span>
                                        )}
                                      </span>
                                      {cell.medal && (
                                        <PlacementMedal medal={cell.medal} className="ml-auto" />
                                      )}
                                    </span>
                                  </Button>
                                ) : null}
                                {compactStandings && rounds && cell.playerId ? (
                                  <span className="hidden print:flex print:flex-col">
                                    <span className="font-semibold">{cell.primary}</span>
                                    {cell.secondary && (
                                      <span className="text-xs tabular-nums">{cell.secondary}</span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="flex min-w-0 w-full items-center gap-2">
                                    {cell.playerId ? (
                                      <PlayerAvatar
                                        name={cell.primary}
                                        playerId={cell.playerId}
                                        className="size-7 no-print"
                                      />
                                    ) : null}
                                    <span className="flex min-w-0 flex-col">
                                      <span className="flex items-center gap-1.5">
                                        <span className="break-words font-semibold text-foreground [overflow-wrap:anywhere]">
                                          {cell.primary}
                                        </span>
                                      </span>
                                      {cell.secondary && (
                                        <span className="text-xs tabular-nums text-muted-foreground">
                                          {cell.secondary}
                                        </span>
                                      )}
                                    </span>
                                    {cell.medal && (
                                      <PlacementMedal medal={cell.medal} className="ml-auto" />
                                    )}
                                  </span>
                                )}
                              </>
                            ) : (
                              cell
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {compactStandings ? (
              <ScrollEdgeFades
                edges={scrollEdges}
                leftClassName="hidden"
                rightClassName="z-40 w-7 from-card via-card/80 md:w-12"
              />
            ) : null}
          </div>
        )}

        {truncated && (
          <div className="no-print">
            <Button variant="outline" size="sm" onClick={() => setExpanded(true)}>
              Show all {table.rows.length} rows
            </Button>
          </div>
        )}

        {table.footnotes.length > 0 && (
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {table.footnotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </section>
      <GameResultDialog
        game={selectedGame}
        onOpenChange={(open) => {
          if (!open) setSelectedGame(null);
        }}
      />
      <PlayerMatchesDialog
        player={selectedPlayer}
        rounds={rounds ?? []}
        pinned={selectedPlayer ? (pinnedPlayerIds?.has(selectedPlayer.playerId) ?? false) : false}
        onTogglePin={onTogglePlayerPin}
        onOpenChange={(open) => {
          if (!open) setSelectedPlayer(null);
        }}
      />
    </TooltipProvider>
  );
}
