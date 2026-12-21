// Online Tournaments, Phase 6 — ChessManager's own piece set.
//
// Original geometric silhouettes drawn here as plain SVG paths: no Lichess
// asset, no third-party piece set, no external image request. The shapes are
// built from the same rounded-block language as the rest of the product, so a
// ChessManager board is recognisable at a glance and never reads as Lichess.
//
// Light and dark pieces share one silhouette and differ only by fill and
// outline, which keeps them legible on small phone boards.

import { memo } from "react";

export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
export type PieceColor = "w" | "b";

/** Silhouettes on a 0..45 grid, sitting on a common base. */
const BASE = "M9 39h27v4H9z M12 34h21v5H12z";

const SHAPES: Record<PieceType, string> = {
  // Pawn: head, collar, body.
  p: `${BASE} M22.5 9a6 6 0 0 1 6 6 6 6 0 0 1-2.2 4.6c2.6 1.8 4.2 4.6 4.7 8.4h-17c.5-3.8 2.1-6.6 4.7-8.4A6 6 0 0 1 16.5 15a6 6 0 0 1 6-6z M15 28h15v6H15z`,
  // Knight: angular head facing the player's left.
  n: `${BASE} M14 34c0-7 2-11 6-14 1.4-1 1.8-2 1.2-3.4L19 12l3.4-3 2.6 2.6L28 9l2.6 4c2.4 3.6 3.4 8 3.4 13.4V34H14z M18.4 20.6a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4z`,
  // Bishop: mitre with a slit.
  b: `${BASE} M22.5 8l1.8 3.2c3.6 2.4 5.7 5.8 5.7 9.6 0 3.4-1.6 6.2-4.4 8.4h4.4v4.8H15v-4.8h4.4c-2.8-2.2-4.4-5-4.4-8.4 0-3.8 2.1-7.2 5.7-9.6L22.5 8z M21.4 17.6h2.2v6.8h-2.2z M19.2 20.4h6.6v2.2h-6.6z`,
  // Rook: crenellated tower.
  r: `${BASE} M13 10h4.6v3.4h4.4V10h4.4v3.4H31V10h1v7l-3 3v11l3 3H14l3-3V20l-3-3v-7h-1z`,
  // Queen: five points over a crown band.
  q: `${BASE} M11 15l3.4 6 2.8-8 3.3 8L22.5 12l1.9 9 3.4-8 2.8 8 3.4-6 -2.1 15H13.1L11 15z M13.5 31h18v3.4h-18z`,
  // King: cross over a crown band.
  k: `${BASE} M21.2 7h2.6v3.4h3.4V13h-3.4v3.2h-2.6V13h-3.4v-2.6h3.4V7z M12.5 18h20l-2 13h-16l-2-13z M13.5 31h18v3.4h-18z`,
};

export const ChessPiece = memo(function ChessPiece({
  type,
  color,
  className,
}: {
  type: PieceType;
  color: PieceColor;
  className?: string;
}) {
  const light = color === "w";
  return (
    <svg
      viewBox="0 0 45 45"
      className={className}
      aria-hidden
      focusable="false"
      style={{
        fill: light ? "var(--board-piece-light)" : "var(--board-piece-dark)",
        stroke: light ? "var(--board-piece-dark)" : "var(--board-piece-light)",
        strokeWidth: light ? 1.4 : 0.9,
        strokeLinejoin: "round",
      }}
    >
      <path d={SHAPES[type]} />
    </svg>
  );
});
