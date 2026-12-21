import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import type {
  PlayoffBundle,
  PlayoffMatch,
  PlayoffMatchResult,
} from "@/services/playoffs/playoffs.types";
import { MatchCard } from "./MatchCard";
import {
  BracketArrow,
  BracketDownArrow,
  BracketFeederLines,
  CONNECTOR_STUB,
  CONNECTOR_WIDTH,
} from "./BracketConnector";

const CARD_WIDTH = 272;
const SIBLING_GAP = 20;

interface Props {
  bundle: PlayoffBundle;
  /** Organizers get result buttons; spectators get a read-only bracket. */
  editable?: boolean;
  busy?: boolean;
  onRecord?: (matchId: string, result: PlayoffMatchResult) => void;
  onClear?: (matchId: string) => void;
}

type Who = (id: string | null) => { name: string; seed?: number };

/** A feeder match is "decided" once a winner exists or it is a bye. */
function isDecided(match: PlayoffMatch): boolean {
  return !!match.winner_player_id || match.is_bye;
}

/**
 * Bracket view (ADR-0018 UI layer). Desktop renders a connected tournament
 * bracket — rounds left to right, right-angle connector lines from each feeder
 * board into the match it advances to. Small screens stack the rounds with
 * downward progression indicators. Purely presentational: no playoff logic here.
 */
export function BracketView({ bundle, editable = false, busy = false, onRecord, onClear }: Props) {
  const names = new Map(bundle.players.map((p) => [p.player_id, p.name]));
  const seeds = new Map(bundle.players.map((p) => [p.player_id, p.seed]));

  const who: Who = (id) => {
    if (!id) return { name: "TBD", seed: undefined };
    return { name: names.get(id) ?? "Unknown", seed: seeds.get(id) };
  };

  const allMatches = useMemo(() => bundle.rounds.flatMap((r) => r.matches), [bundle.rounds]);
  const feeders = useMemo(() => {
    const map = new Map<string, PlayoffMatch[]>();
    for (const m of allMatches) {
      if (!m.next_match_id) continue;
      const list = map.get(m.next_match_id) ?? [];
      list.push(m);
      map.set(m.next_match_id, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.board_number - b.board_number);
    return map;
  }, [allMatches]);

  const finals = allMatches.filter((m) => !m.next_match_id);
  const cardProps = { who, editable, busy, onRecord, onClear };

  return (
    <div className="space-y-4">
      {bundle.champion_name && (
        <div className="rounded-md border border-primary/40 bg-primary/10 p-3 type-subheadline">
          <span className="font-medium">Champion:</span> {bundle.champion_name}
        </div>
      )}

      {/* Desktop / tablet: connected bracket */}
      <div className="hidden overflow-x-auto pb-2 md:block">
        <div className="inline-block min-w-full">
          <div className="flex">
            {bundle.rounds.map((round) => (
              <div
                key={round.id}
                className="flex items-center justify-between gap-2 pb-2"
                style={{ width: CARD_WIDTH, marginRight: CONNECTOR_WIDTH }}
              >
                <h3 className="truncate type-subheadline font-semibold tracking-tight">
                  {round.label}
                </h3>
                <Badge variant={round.status === "completed" ? "default" : "secondary"}>
                  {round.status}
                </Badge>
              </div>
            ))}
          </div>

          <div className="flex flex-col" style={{ gap: SIBLING_GAP }}>
            {finals.map((match) => (
              <BracketNode key={match.id} match={match} feeders={feeders} {...cardProps} />
            ))}
          </div>
        </div>
      </div>

      {/* Mobile: stacked rounds with downward progression indicators */}
      <div className="space-y-2 md:hidden">
        {bundle.rounds.map((round, index) => (
          <section key={round.id} className="space-y-2">
            <header className="flex items-center justify-between gap-2">
              <h3 className="type-subheadline font-semibold tracking-tight">{round.label}</h3>
              <Badge variant={round.status === "completed" ? "default" : "secondary"}>
                {round.status}
              </Badge>
            </header>
            <ul className="space-y-2">
              {round.matches.map((match) => (
                <li key={match.id}>
                  <MatchCard match={match} {...cardProps} />
                </li>
              ))}
            </ul>
            {index < bundle.rounds.length - 1 && (
              <BracketDownArrow label={`Winners advance to ${bundle.rounds[index + 1].label}`} />
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

interface NodeProps {
  match: PlayoffMatch;
  feeders: Map<string, PlayoffMatch[]>;
  who: Who;
  editable?: boolean;
  busy?: boolean;
  onRecord?: (matchId: string, result: PlayoffMatchResult) => void;
  onClear?: (matchId: string) => void;
}

/**
 * One bracket match plus, recursively, the sub-bracket that feeds it. The card
 * is vertically centred against its feeders, so the connector lines meet the
 * middle of each card without absolute measuring.
 */
function BracketNode({ match, feeders, ...rest }: NodeProps) {
  const kids = feeders.get(match.id) ?? [];

  return (
    <div className="flex items-center">
      {kids.length > 0 && (
        <>
          <div className="flex flex-col justify-center" style={{ gap: SIBLING_GAP }}>
            {kids.map((kid, index) => (
              <div key={kid.id} className="relative flex" style={{ paddingRight: CONNECTOR_STUB }}>
                <BracketNode match={kid} feeders={feeders} {...rest} />
                <BracketFeederLines
                  decided={isDecided(kid)}
                  first={index === 0}
                  last={index === kids.length - 1}
                  spine={kids.length > 1}
                />
              </div>
            ))}
          </div>
          <BracketArrow decided={kids.some(isDecided)} />
        </>
      )}
      <div className="shrink-0" style={{ width: CARD_WIDTH }}>
        <MatchCard match={match} {...rest} />
      </div>
    </div>
  );
}
