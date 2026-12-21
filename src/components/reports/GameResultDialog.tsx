import { Crown } from "lucide-react";

import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { resultScore } from "@/lib/reports/tournament-reports";
import type { PublicPairing } from "@/services/public/public.types";
import type { ResultCode } from "@/services/round/rounds.schema";

interface GameResultDialogProps {
  game: { round: number; pairing: PublicPairing } | null;
  onOpenChange: (open: boolean) => void;
}

export function resultSummary(code: ResultCode | null, isBye: boolean): string {
  if (isBye || code === "bye") return "Bye awarded";
  switch (code) {
    case "1-0":
      return "White wins";
    case "0-1":
      return "Black wins";
    case "0.5-0.5":
      return "Draw";
    case "forfeit_w":
      return "Black wins by forfeit";
    case "forfeit_b":
      return "White wins by forfeit";
    case "unplayed":
      return "Game unplayed";
    default:
      return "Result recorded";
  }
}

function PlayerSide({
  color,
  name,
  playerId,
  registrationNumber,
}: {
  color: "White" | "Black";
  name: string;
  playerId: string | null;
  registrationNumber: string | null;
}) {
  const isWhite = color === "White";

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center text-center">
      <div
        className={
          isWhite
            ? "relative mb-3 grid size-16 place-items-center rounded-lg border-2 border-border bg-board-piece-light"
            : "relative mb-3 grid size-16 place-items-center rounded-lg border-2 border-foreground/30 bg-board-piece-dark"
        }
      >
        {playerId ? (
          <PlayerAvatar
            name={name}
            playerId={playerId}
            className="size-11 border border-border bg-card"
          />
        ) : (
          <Crown
            aria-hidden="true"
            className={isWhite ? "size-8 text-board-piece-dark" : "size-8 text-board-piece-light"}
          />
        )}
        <span
          aria-hidden="true"
          className={
            isWhite
              ? "absolute -bottom-1 -right-1 size-4 rounded-full border-2 border-popover bg-board-piece-light shadow-elevation-sm"
              : "absolute -bottom-1 -right-1 size-4 rounded-full border-2 border-popover bg-board-piece-dark shadow-elevation-sm"
          }
        />
      </div>
      <span className="type-caption font-semibold uppercase text-muted-foreground">{color}</span>
      <span className="mt-1 max-w-full break-words type-body-strong text-foreground">{name}</span>
      {registrationNumber ? (
        <span className="mt-0.5 type-caption tabular text-muted-foreground">
          {registrationNumber}
        </span>
      ) : null}
    </div>
  );
}

export function GameResultDialog({ game, onOpenChange }: GameResultDialogProps) {
  const pairing = game?.pairing;
  const whiteName = pairing?.white_name ?? "—";
  const blackName = pairing?.is_bye ? "Bye" : (pairing?.black_name ?? "—");

  return (
    <ResponsiveDialog
      open={game !== null}
      onOpenChange={onOpenChange}
      title={game ? `Round ${game.round}` : "Game result"}
      description={pairing ? `Board ${pairing.board_number}` : undefined}
      className="max-w-lg gap-0 p-0"
      sheetClassName="gap-0"
    >
      {game && pairing ? (
        <div className="border-t border-border bg-popover px-5 py-6 sm:px-6 sm:py-8">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 sm:gap-4">
            <PlayerSide
              color="White"
              name={whiteName}
              playerId={pairing.white_player_id}
              registrationNumber={pairing.white_registration_number}
            />

            <div className="flex min-w-20 flex-col items-center px-1 pt-4 sm:min-w-28 sm:px-3">
              <span className="whitespace-nowrap text-3xl font-bold tabular-nums text-foreground sm:text-4xl">
                {resultScore(pairing.result_code)}
              </span>
              <span className="mt-2 rounded-sm border border-border bg-muted px-2 py-1 text-center type-caption font-semibold uppercase text-muted-foreground">
                {resultSummary(pairing.result_code, pairing.is_bye)}
              </span>
            </div>

            <PlayerSide
              color="Black"
              name={blackName}
              playerId={pairing.black_player_id}
              registrationNumber={pairing.black_registration_number}
            />
          </div>
        </div>
      ) : null}
    </ResponsiveDialog>
  );
}
