import { Fragment } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  PLAYOFF_MATCH_RESULT_LABELS,
  type PlayoffMatch,
  type PlayoffMatchResult,
} from "@/services/playoffs/playoffs.types";
import { isPlayable } from "@/services/playoffs/progress-playoff";

export interface MatchCardProps {
  match: PlayoffMatch;
  /** Resolves a player id to `{ name, seed }` for display. */
  who: (id: string | null) => { name: string; seed?: number };
  editable?: boolean;
  busy?: boolean;
  onRecord?: (matchId: string, result: PlayoffMatchResult) => void;
  onClear?: (matchId: string) => void;
}

/**
 * A single bracket match card. Unchanged visually from Phase 14 — extracted so
 * the stacked (mobile) and connected (desktop) bracket layouts share one card.
 */
export function MatchCard({
  match,
  who,
  editable = false,
  busy = false,
  onRecord,
  onClear,
}: MatchCardProps) {
  const white = who(match.white_player_id);
  const black = who(match.black_player_id);
  const canPlay = isPlayable(match);

  return (
    <div className="space-y-2 rounded-md border border-border bg-card p-3 type-subheadline">
      <div className="flex items-center justify-between gap-2 type-caption-1 text-muted-foreground">
        <span>Board {match.board_number}</span>
        {match.is_bye ? (
          <Badge variant="outline">Bye</Badge>
        ) : match.result ? (
          <Badge variant={match.winner_player_id ? "default" : "outline"}>
            {PLAYOFF_MATCH_RESULT_LABELS[match.result]}
          </Badge>
        ) : (
          <span>Pending</span>
        )}
      </div>

      <PlayerLine
        label="W"
        name={white.name}
        seed={white.seed}
        winner={!!match.winner_player_id && match.winner_player_id === match.white_player_id}
      />
      {match.is_bye ? (
        <p className="type-caption-1 text-muted-foreground">Advances without playing</p>
      ) : (
        <PlayerLine
          label="B"
          name={black.name}
          seed={black.seed}
          winner={!!match.winner_player_id && match.winner_player_id === match.black_player_id}
        />
      )}

      {match.replay_count > 0 && !match.winner_player_id && (
        <p className="type-caption-1 text-text-warning">
          Drawn {match.replay_count}× — replay to decide.
        </p>
      )}

      {editable && !match.is_bye && (
        <MatchControls
          match={match}
          canPlay={canPlay}
          busy={busy}
          onRecord={onRecord}
          onClear={onClear}
        />
      )}
    </div>
  );
}

function PlayerLine({
  label,
  name,
  seed,
  winner,
}: {
  label: string;
  name: string;
  seed?: number;
  winner: boolean;
}) {
  return (
    <p className={cn("flex items-center gap-2", winner && "font-semibold")}>
      <span className="w-4 type-caption-1 text-muted-foreground">{label}</span>
      <span className="truncate">{name}</span>
      {seed != null && <span className="type-caption-1 text-muted-foreground">#{seed}</span>}
    </p>
  );
}

function MatchControls({
  match,
  canPlay,
  busy,
  onRecord,
  onClear,
}: {
  match: PlayoffMatch;
  canPlay: boolean;
  busy: boolean;
  onRecord?: (matchId: string, result: PlayoffMatchResult) => void;
  onClear?: (matchId: string) => void;
}) {
  const results: PlayoffMatchResult[] = ["white_win", "draw", "black_win"];
  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {results.map((result) => (
        <Fragment key={result}>
          <Button
            size="sm"
            variant={match.result === result ? "default" : "outline"}
            disabled={!canPlay || busy}
            onClick={() => onRecord?.(match.id, result)}
            aria-label={`Record ${PLAYOFF_MATCH_RESULT_LABELS[result]} on board ${match.board_number}`}
          >
            {PLAYOFF_MATCH_RESULT_LABELS[result]}
          </Button>
        </Fragment>
      ))}
      {match.result && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onClear?.(match.id)}>
          Clear
        </Button>
      )}
      {!canPlay && (
        <span className="self-center type-caption-1 text-muted-foreground">
          Waiting for players
        </span>
      )}
    </div>
  );
}
