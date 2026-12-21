import { useCallback, useEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PanelEmpty } from "@/components/common/PanelStates";
import {
  RESULT_CODES,
  RESULT_LABELS,
  whiteScoreFor,
  type ResultCode,
} from "@/services/round/rounds.schema";
import type { PairingRow } from "@/services/round/rounds.mappers";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";

interface Props {
  pairings: PairingRow[];
  /** Result entry is enabled once the round is in progress. */
  resultsEnabled: boolean;
  /** Manual editing entry point; hidden when the round is locked. */
  onEdit?: () => void;
  onResultChange?: (pairingId: string, code: ResultCode) => void;
  /** Pairing ids with an in-flight save. Scoped per board so other boards stay live. */
  pendingIds?: Record<string, boolean>;
  /** Last failed save per pairing id, already board-identified by the caller. */
  errors?: Record<string, string>;
}

/** Keyboard shortcut map for fast result entry. */
export const RESULT_SHORTCUTS: Record<string, ResultCode> = {
  "1": "1-0",
  w: "1-0",
  "2": "0.5-0.5",
  d: "0.5-0.5",
  "=": "0.5-0.5",
  "3": "0-1",
  b: "0-1",
};

/** Resolve a keypress to a result code, or null when it is not a shortcut. */
export function shortcutFor(key: string): ResultCode | null {
  return RESULT_SHORTCUTS[key.toLowerCase()] ?? null;
}

const PRIMARY_CODES: ResultCode[] = ["1-0", "0.5-0.5", "0-1"];

function codeGlyph(code: ResultCode): string {
  return code === "0.5-0.5" ? "½-½" : code === "1-0" ? "1-0" : code === "0-1" ? "0-1" : code;
}

const SUB_LABELS: Record<string, string> = {
  "1-0": "White wins",
  "0.5-0.5": "Draw",
  "0-1": "Black wins",
};

/** Which primary button is highlighted: forfeits highlight the side that scored. */
function primaryFor(code: ResultCode | null): ResultCode | null {
  if (code === "forfeit_b") return "1-0";
  if (code === "forfeit_w") return "0-1";
  return code;
}

function formatScore(v: number) {
  return v === 0.5 ? "½" : String(v);
}

function BoardPlayer({
  name,
  playerId,
  tag,
  score,
  manual,
}: {
  name: string;
  playerId: string | null;
  tag: string;
  score: number | null;
  manual?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounds-board-player",
        score === 1 && "rounds-board-win",
        score === 0 && "rounds-board-lose",
      )}
    >
      <PlayerAvatar name={name} playerId={playerId} className="size-8" />
      <span className="rounds-board-name">{name}</span>
      {manual ? <Badge variant="outline">manual</Badge> : null}
      <span className="rounds-board-tag">{tag}</span>
      {score !== null ? <span className="rounds-board-score">{formatScore(score)}</span> : null}
    </div>
  );
}

/**
 * Result control: three large primary choices plus the "⋯" list for special
 * results. Saves go through the caller, scoped per board.
 */
function ResultControl({
  pairing,
  onResultChange,
  pending,
  boardNumber,
}: {
  pairing: PairingRow;
  onResultChange: (pairingId: string, code: ResultCode) => void;
  pending: boolean;
  boardNumber: number;
}) {
  const selected = pairing.result?.result_code ?? null;
  const highlighted = primaryFor(selected);
  const [menuOpen, setMenuOpen] = useState(false);
  const touchOrigin = useRef<{ x: number; y: number } | null>(null);
  const touchScrolled = useRef(false);
  const touchWasOpen = useRef(false);
  const lastPointer = useRef("");
  return (
    <div className="rounds-board-controls">
      <div role="group" aria-label={`Result for board ${boardNumber}`} className="rounds-board-seg">
        {PRIMARY_CODES.map((code) => (
          <Button
            variant="ghost"
            key={code}
            type="button"
            disabled={pending}
            aria-label={RESULT_LABELS[code]}
            aria-pressed={highlighted === code}
            onClick={() => onResultChange(pairing.id, code)}
            className="rounds-board-choice"
          >
            <b>{codeGlyph(code)}</b>
            <small>{SUB_LABELS[code]}</small>
          </Button>
        ))}
      </div>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          asChild
          // Guard the Radix trigger itself: guarding its child still lets
          // Radix open on pointerdown before a touch becomes a scroll.
          onPointerDown={(event) => {
            lastPointer.current = event.pointerType;
            if (event.pointerType !== "touch") return;
            touchOrigin.current = { x: event.clientX, y: event.clientY };
            touchScrolled.current = false;
            touchWasOpen.current = menuOpen;
            event.preventDefault();
          }}
          onPointerMove={(event) => {
            if (event.pointerType !== "touch" || !touchOrigin.current) return;
            const dx = event.clientX - touchOrigin.current.x;
            const dy = event.clientY - touchOrigin.current.y;
            if (dx * dx + dy * dy > 100) touchScrolled.current = true;
          }}
          onPointerUp={(event) => {
            if (event.pointerType === "touch") touchOrigin.current = null;
          }}
          onPointerCancel={() => {
            if (touchOrigin.current) touchScrolled.current = true;
            touchOrigin.current = null;
          }}
          onClick={(event) => {
            if (lastPointer.current !== "touch") return;
            event.preventDefault();
            event.stopPropagation();
            lastPointer.current = "";
            if (touchScrolled.current) {
              touchScrolled.current = false;
              return;
            }
            if (!pending) setMenuOpen(!touchWasOpen.current);
          }}
        >
          <Button
            variant="outline"
            size="icon"
            disabled={pending}
            aria-label={`Special result for board ${boardNumber}`}
            className="rounds-board-more"
          >
            <MoreHorizontal className="size-5" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        {pending ? (
          <span role="status" className="animate-pulse text-muted-foreground type-caption1">
            Saving…
          </span>
        ) : null}
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Board {boardNumber} · special result</DropdownMenuLabel>
          {RESULT_CODES.filter((c) => c !== "bye" && !PRIMARY_CODES.includes(c)).map((c) => (
            <DropdownMenuItem
              key={c}
              onSelect={() => onResultChange(pairing.id, c)}
              className={cn(selected === c && "font-semibold")}
            >
              {RESULT_LABELS[c]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function ResultReadout({ pairing }: { pairing: PairingRow }) {
  if (pairing.is_bye)
    return <span className="type-subheadline text-text-secondary">1 – 0 (bye)</span>;
  return (
    <span
      className={cn("type-subheadline", pairing.result ? "text-foreground" : "text-text-secondary")}
    >
      {pairing.result ? RESULT_LABELS[pairing.result.result_code] : "—"}
    </span>
  );
}

export function PairingsTable({
  pairings,
  resultsEnabled,
  onEdit,
  onResultChange,
  pendingIds,
  errors,
}: Props) {
  const rowRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    rowRefs.current = rowRefs.current.slice(0, pairings.length);
  }, [pairings.length]);

  const focusRow = useCallback((index: number) => {
    const row = rowRefs.current[index];
    if (row) row.focus();
  }, []);

  const onRowKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>, index: number, pairing: PairingRow) => {
      if (event.key === "ArrowDown" || event.key === "Enter") {
        event.preventDefault();
        focusRow(Math.min(index + 1, pairings.length - 1));
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        focusRow(Math.max(index - 1, 0));
        return;
      }
      if (!resultsEnabled || !onResultChange || pairing.is_bye) return;
      // Per-board pending only: a save on this board never blocks another board.
      if (pendingIds?.[pairing.id]) return;
      const code = shortcutFor(event.key);
      if (!code) return;
      event.preventDefault();
      onResultChange(pairing.id, code);
      // Move on to the next board so entry stays on the keyboard.
      focusRow(Math.min(index + 1, pairings.length - 1));
    },
    [focusRow, onResultChange, pairings.length, pendingIds, resultsEnabled],
  );

  if (pairings.length === 0) {
    return (
      <PanelEmpty
        title="No pairings yet."
        description="Generate the round to create the board list."
      />
    );
  }

  const entryActive = resultsEnabled && !!onResultChange;

  return (
    <div className="space-y-3">
      {onEdit ? (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" className="press" onClick={onEdit}>
            Edit pairings
          </Button>
        </div>
      ) : null}

      {/* Board cards: one card per board on every screen size (grid on wider screens). */}
      <div className="rounds-boards">
        {pairings.map((p, index) => {
          const resulted = p.is_bye || !!p.result;
          const error = errors?.[p.id];
          const code = p.is_bye ? ("bye" as ResultCode) : (p.result?.result_code ?? null);
          const ws = code ? whiteScoreFor(code) : null;
          const bs =
            code && code !== "unplayed" && code !== "bye" && ws !== null ? 1 - ws : code ? 0 : null;
          return (
            <article
              key={p.id}
              ref={(el) => {
                rowRefs.current[index] = el;
              }}
              tabIndex={resultsEnabled ? 0 : -1}
              onKeyDown={(e) => onRowKeyDown(e, index, p)}
              aria-label={`Board ${p.board_number}`}
              className={cn("rounds-board", resulted && "rounds-board-done")}
            >
              <div className="rounds-board-top">
                <span className="rounds-board-number">{p.board_number}</span>
                <div className="min-w-0">
                  <BoardPlayer
                    name={p.white?.name ?? "—"}
                    playerId={p.white_player_id}
                    tag={code === "forfeit_w" ? "White · forfeit" : "White"}
                    score={ws}
                    manual={p.is_manual}
                  />
                  {p.is_bye ? (
                    <div className="rounds-board-player">
                      <Badge variant="secondary">Bye</Badge>
                    </div>
                  ) : (
                    <BoardPlayer
                      name={p.black?.name ?? "—"}
                      playerId={p.black_player_id}
                      tag={code === "forfeit_b" ? "Black · forfeit" : "Black"}
                      score={bs}
                    />
                  )}
                </div>
              </div>
              {p.is_bye || !entryActive ? (
                <div className="mt-3">
                  <ResultReadout pairing={p} />
                </div>
              ) : (
                <ResultControl
                  pairing={p}
                  onResultChange={(id, result) => onResultChange?.(id, result)}
                  pending={!!pendingIds?.[p.id]}
                  boardNumber={p.board_number}
                />
              )}
              {error ? (
                <p role="alert" className="mt-1.5 type-caption-1 text-destructive">
                  {error}
                </p>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
