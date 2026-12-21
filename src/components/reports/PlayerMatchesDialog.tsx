import { useState } from "react";
import { Pin } from "lucide-react";

import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { Button } from "@/components/ui/button";
import { resultScore } from "@/lib/reports/tournament-reports";
import type { PublicPairing, PublicRound } from "@/services/public/public.types";
import { GameResultDialog, resultSummary } from "@/components/reports/GameResultDialog";

export interface PlayerMatchesSelection {
  name: string;
  playerId: string;
  registrationNumber: string | null;
}

interface PlayerMatchesDialogProps {
  player: PlayerMatchesSelection | null;
  rounds: PublicRound[];
  onOpenChange: (open: boolean) => void;
  pinned?: boolean;
  onTogglePin?: (playerId: string) => void;
}

interface PlayerMatch {
  round: number;
  pairing: PublicPairing;
  color: "White" | "Black" | "Bye";
  opponent: string | null;
  score: string;
  summary: string;
}

function matchesFor(playerId: string, rounds: PublicRound[]): PlayerMatch[] {
  const matches: PlayerMatch[] = [];
  for (const round of rounds) {
    for (const pairing of round.pairings) {
      const isWhite = pairing.white_player_id === playerId;
      const isBlack = pairing.black_player_id === playerId;
      if (!isWhite && !isBlack) continue;
      matches.push({
        round: round.round_number,
        pairing,
        color: pairing.is_bye ? "Bye" : isWhite ? "White" : "Black",
        opponent: pairing.is_bye ? null : isWhite ? pairing.black_name : pairing.white_name,
        score: resultScore(pairing.result_code),
        summary: resultSummary(pairing.result_code, pairing.is_bye),
      });
    }
  }
  return matches.sort((a, b) => a.round - b.round);
}

/**
 * All of one player's games across the published rounds, built from the same
 * public snapshot pairings as the standings round cells. Selecting a match
 * opens the regular game result dialog.
 */
export function PlayerMatchesDialog({
  player,
  rounds,
  onOpenChange,
  pinned = false,
  onTogglePin,
}: PlayerMatchesDialogProps) {
  const [selectedGame, setSelectedGame] = useState<{
    round: number;
    pairing: PublicPairing;
  } | null>(null);

  const matches = player ? matchesFor(player.playerId, rounds) : [];

  return (
    <>
      <ResponsiveDialog
        open={player !== null}
        onOpenChange={onOpenChange}
        title={player?.name ?? "Player matches"}
        description={player?.registrationNumber ?? undefined}
        className="max-w-lg gap-0 p-0"
        headerClassName="px-5 py-4 pr-12"
        sheetClassName="gap-0"
      >
        {player ? (
          <div className="border-t border-border bg-popover px-4 py-4 sm:px-5">
            <div className="mb-3 flex items-center gap-3">
              <PlayerAvatar
                name={player.name}
                playerId={player.playerId}
                className="size-10 border border-border bg-card"
              />
              <div className="min-w-0">
                <p className="break-words type-body-strong text-foreground">{player.name}</p>
                <p className="type-caption text-muted-foreground">
                  {matches.length} match{matches.length === 1 ? "" : "es"} in published rounds
                </p>
              </div>
              {onTogglePin && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="ml-auto size-9 shrink-0 text-muted-foreground hover:text-primary data-[pinned=true]:text-primary"
                  data-pinned={pinned}
                  aria-label={
                    pinned ? `Unpin ${player.name} from top` : `Pin ${player.name} to top`
                  }
                  aria-pressed={pinned}
                  title={pinned ? "Unpin from top" : "Pin to top"}
                  onClick={() => onTogglePin(player.playerId)}
                >
                  <Pin className="size-4" fill={pinned ? "currentColor" : "none"} />
                </Button>
              )}
            </div>

            {matches.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No published games yet.
              </p>
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {matches.map((match) => (
                  <li key={match.round}>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-auto w-full items-center justify-between gap-3 rounded-none px-3 py-2.5 text-left font-normal hover:bg-muted/60"
                      aria-label={`Round ${match.round}: ${match.pairing.white_name ?? "Player"} versus ${
                        match.pairing.is_bye ? "bye" : (match.pairing.black_name ?? "Player")
                      }, ${match.score}`}
                      onClick={() =>
                        setSelectedGame({ round: match.round, pairing: match.pairing })
                      }
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border bg-muted type-caption font-semibold tabular text-muted-foreground">
                          R{match.round}
                        </span>
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-medium text-foreground">
                            {match.color === "Bye" ? "Bye" : `vs ${match.opponent ?? "—"}`}
                          </span>
                          <span className="block type-caption text-muted-foreground">
                            {match.color === "Bye"
                              ? match.summary
                              : `${match.color} · ${match.summary}`}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                        {match.score}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </ResponsiveDialog>

      <GameResultDialog
        game={selectedGame}
        onOpenChange={(open) => {
          if (!open) setSelectedGame(null);
        }}
      />
    </>
  );
}
