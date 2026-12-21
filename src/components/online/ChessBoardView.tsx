// Online Tournaments, Phase 6 — the ChessManager board.
//
// ChessManager's own board: its own square palette, its own piece set (see
// ChessPiece.tsx), its own selection and legal-move treatment. It deliberately
// does not imitate Lichess' board, and it embeds nothing from lichess.org —
// Lichess is chess infrastructure, not the player's interface.
//
// `chess.js` is used only to know which local click is a plausible legal move;
// Lichess remains the single authority for the position and for accepting the
// move. The whole board is memoised so a clock tick cannot repaint it.

import { memo, useMemo, useState } from "react";
import { Chess, type Square } from "chess.js";

import { cn } from "@/lib/utils";
import { ChessPiece, type PieceType } from "@/components/online/ChessPiece";
import type { GameSide } from "@/lib/online/board";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"] as const;

export interface ChessBoardViewProps {
  /** Space separated UCI moves from the Board API stream. */
  moves: string;
  /** "startpos" or a FEN, as reported by the stream. */
  initialFen: string;
  orientation: GameSide;
  /** Disabled while it isn't the player's move or the game is over. */
  interactive: boolean;
  onMove: (uci: string) => void;
}

function buildPosition(initialFen: string, moves: string): Chess {
  const chess = initialFen && initialFen !== "startpos" ? new Chess(initialFen) : new Chess();
  for (const move of moves.trim() ? moves.trim().split(/\s+/) : []) {
    try {
      chess.move({
        from: move.slice(0, 2) as Square,
        to: move.slice(2, 4) as Square,
        ...(move.length > 4 ? { promotion: move[4] } : {}),
      });
    } catch {
      // The stream is authoritative; an unreplayable move simply stops replay.
      break;
    }
  }
  return chess;
}

function lastMoveSquares(moves: string): { from: string; to: string } | null {
  const list = moves.trim() ? moves.trim().split(/\s+/) : [];
  const last = list[list.length - 1];
  if (!last || last.length < 4) return null;
  return { from: last.slice(0, 2), to: last.slice(2, 4) };
}

export const ChessBoardView = memo(function ChessBoardView({
  moves,
  initialFen,
  orientation,
  interactive,
  onMove,
}: ChessBoardViewProps) {
  const [selected, setSelected] = useState<Square | null>(null);
  const chess = useMemo(() => buildPosition(initialFen, moves), [initialFen, moves]);
  const last = useMemo(() => lastMoveSquares(moves), [moves]);

  const targets = useMemo(() => {
    if (!selected || !interactive) return new Set<string>();
    try {
      return new Set(chess.moves({ square: selected, verbose: true }).map((move) => move.to));
    } catch {
      return new Set<string>();
    }
  }, [chess, selected, interactive]);

  // The king in check gets its own state, so the player never misses it.
  const checkedSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const side = chess.turn();
    for (const row of chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === "k" && cell.color === side) return cell.square as string;
      }
    }
    return null;
  }, [chess]);

  const files = orientation === "white" ? FILES : [...FILES].reverse();
  const ranks = orientation === "white" ? RANKS : [...RANKS].reverse();

  const handleSquare = (square: Square) => {
    if (!interactive) return;
    if (selected && targets.has(square)) {
      const piece = chess.get(selected);
      const promotes =
        piece?.type === "p" && (square.endsWith("8") || square.endsWith("1")) ? "q" : "";
      onMove(`${selected}${square}${promotes}`);
      setSelected(null);
      return;
    }
    const piece = chess.get(square);
    setSelected(piece && piece.color === (orientation === "white" ? "w" : "b") ? square : null);
  };

  return (
    <div
      className="ring-border/60 mx-auto grid w-full grid-cols-8 overflow-hidden rounded-2xl shadow-sm ring-1 select-none"
      role="grid"
      aria-label="Chess board"
    >
      {ranks.map((rank, rankIndex) =>
        files.map((file, fileIndex) => {
          const square = `${file}${rank}` as Square;
          const piece = chess.get(square);
          const dark = (rankIndex + fileIndex) % 2 === 1;
          const isSelected = selected === square;
          const isTarget = targets.has(square);
          const isLast = last ? last.from === square || last.to === square : false;
          const isCheck = checkedSquare === square;
          const pieceName = piece
            ? `${piece.color === "w" ? "White" : "Black"} ${
                { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" }[
                  piece.type
                ]
              }`
            : "Empty";
          const stateLabel = [
            isSelected ? "selected" : null,
            isTarget ? "legal destination" : null,
            isLast ? "last move" : null,
            isCheck ? "in check" : null,
          ]
            .filter(Boolean)
            .join(", ");
          // Coordinates sit in the corners of the edge squares only: readable,
          // and never in the way of a piece on a phone.
          const showFile = rankIndex === ranks.length - 1;
          const showRank = fileIndex === 0;
          return (
            <button
              key={square}
              type="button"
              role="gridcell"
              aria-label={`${square}, ${pieceName}${stateLabel ? `, ${stateLabel}` : ""}`}
              aria-selected={isSelected}
              disabled={!interactive}
              onClick={() => handleSquare(square)}
              className={cn(
                "relative flex aspect-square touch-manipulation items-center justify-center focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none",
                dark ? "bg-board-dark" : "bg-board-light",
                interactive ? "cursor-pointer" : "cursor-default",
              )}
            >
              {isLast ? (
                <span
                  className="bg-board-accent/20 pointer-events-none absolute inset-0"
                  aria-hidden
                />
              ) : null}
              {isCheck ? (
                <span
                  className="bg-board-check/35 pointer-events-none absolute inset-0"
                  aria-hidden
                />
              ) : null}
              {isSelected ? (
                <span
                  className="ring-board-accent pointer-events-none absolute inset-0 ring-[3px] ring-inset"
                  aria-hidden
                />
              ) : null}
              {showRank ? (
                <span className="type-footnote text-foreground/45 pointer-events-none absolute top-0.5 left-1 text-[0.6rem] leading-none">
                  {rank}
                </span>
              ) : null}
              {showFile ? (
                <span className="type-footnote text-foreground/45 pointer-events-none absolute right-1 bottom-0.5 text-[0.6rem] leading-none">
                  {file}
                </span>
              ) : null}
              {piece ? (
                <ChessPiece
                  type={piece.type as PieceType}
                  color={piece.color}
                  className="pointer-events-none relative h-[86%] w-[86%] drop-shadow-sm"
                />
              ) : null}
              {isTarget ? (
                <span
                  className={cn(
                    "pointer-events-none absolute",
                    piece
                      ? "ring-board-accent/70 inset-[8%] rounded-full ring-4"
                      : "bg-board-accent/45 h-[26%] w-[26%] rounded-full",
                  )}
                  aria-hidden
                />
              ) : null}
            </button>
          );
        }),
      )}
    </div>
  );
});
