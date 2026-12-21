import type {
  PlayerStats,
  PlayerStatsMap,
  RoundOutcome,
  StandingsInput,
  StandingsInputPairing,
} from "./standings.types";

/** Score awarded to White for each result code. Mirrors `whiteScoreFor`. */
function whiteScore(code: string | null): number | null {
  switch (code) {
    case "1-0":
    case "bye":
    case "forfeit_b":
      return 1;
    case "0.5-0.5":
      return 0.5;
    case "0-1":
    case "forfeit_w":
    case "unplayed":
      return 0;
    default:
      return null;
  }
}

function initStats(p: {
  id: string;
  name: string;
  rating: number;
  is_active?: boolean;
}): PlayerStats {
  return {
    player_id: p.id,
    name: p.name,
    rating: p.rating,
    is_active: p.is_active !== false,
    score: 0,
    gamesPlayed: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    byes: 0,
    whiteGames: 0,
    blackGames: 0,
    runningScores: [],
    rounds: [],
  };
}

function isPlayedCode(code: string | null): boolean {
  return code === "1-0" || code === "0-1" || code === "0.5-0.5";
}

/**
 * Pure derivation of per-player statistics from raw rounds/pairings/results.
 * The engine never persists anything (ADR-0003, ADR-0013).
 */
export function computePlayerStats(input: StandingsInput): PlayerStatsMap {
  const stats: PlayerStatsMap = new Map();
  for (const p of input.players) stats.set(p.id, initStats(p));

  const rounds = [...input.rounds]
    .filter((r) => (input.throughRound ? r.round_number <= input.throughRound : true))
    .sort((a, b) => a.round_number - b.round_number);

  for (const round of rounds) {
    if (!round.is_scored) continue;
    for (const pairing of round.pairings) {
      applyPairing(stats, round.round_number, pairing);
    }
    // Record running score for every player that had a round entry.
    for (const s of stats.values()) {
      if (s.rounds.length && s.rounds[s.rounds.length - 1].round_number === round.round_number) {
        s.runningScores.push(s.score);
      }
    }
  }

  return stats;
}

function applyPairing(
  stats: PlayerStatsMap,
  roundNumber: number,
  pairing: StandingsInputPairing,
): void {
  const white = pairing.white_player_id ? stats.get(pairing.white_player_id) : null;
  const black = pairing.black_player_id ? stats.get(pairing.black_player_id) : null;
  const code = pairing.result_code;
  const ws = whiteScore(code);

  if (pairing.is_bye) {
    const byeScore = ws;
    if (white && byeScore !== null) {
      const outcome: RoundOutcome = {
        round_number: roundNumber,
        opponent_id: null,
        color: null,
        score: byeScore,
        is_bye: true,
        played: false,
        pending: false,
      };
      white.score += byeScore;
      white.byes += 1;
      white.rounds.push(outcome);
    } else if (white) {
      white.rounds.push({
        round_number: roundNumber,
        opponent_id: null,
        color: null,
        score: 0,
        is_bye: true,
        played: false,
        pending: true,
      });
    }
    return;
  }

  // A recorded result stays valid when one side has since been removed from
  // the tournament (enrolment deleted): score the remaining player from the
  // stored result instead of treating the game as pending. Nothing invented —
  // only an existing result code is applied.
  if (ws !== null && (white || black) && !(white && black)) {
    const present = (white ?? black)!;
    const isWhite = Boolean(white);
    const score = isWhite ? ws : 1 - ws;
    const played = isPlayedCode(code);
    present.rounds.push({
      round_number: roundNumber,
      opponent_id: isWhite ? pairing.black_player_id : pairing.white_player_id,
      color: isWhite ? "W" : "B",
      score,
      is_bye: false,
      played,
      pending: false,
    });
    present.score += score;
    present.gamesPlayed += 1;
    if (isWhite) present.whiteGames += 1;
    else present.blackGames += 1;
    const presentWon =
      code === "1-0" || code === "forfeit_b"
        ? isWhite
        : code === "0-1" || code === "forfeit_w"
          ? !isWhite
          : null;
    if (code === "0.5-0.5") present.draws += 1;
    else if (presentWon === true) present.wins += 1;
    else if (presentWon === false) present.losses += 1;
    return;
  }

  if (!white || !black || ws === null) {
    // Not enough info to score this pairing yet — still record entries so
    // the color/opponent history stays aligned with the round number.
    if (white) {
      white.rounds.push({
        round_number: roundNumber,
        opponent_id: pairing.black_player_id,
        color: "W",
        score: 0,
        is_bye: false,
        played: false,
        pending: true,
      });
    }
    if (black) {
      black.rounds.push({
        round_number: roundNumber,
        opponent_id: pairing.white_player_id,
        color: "B",
        score: 0,
        is_bye: false,
        played: false,
        pending: true,
      });
    }
    return;
  }

  const played = isPlayedCode(code);
  white.rounds.push({
    round_number: roundNumber,
    opponent_id: black.player_id,
    color: "W",
    score: ws,
    is_bye: false,
    played,
    pending: false,
  });
  black.rounds.push({
    round_number: roundNumber,
    opponent_id: white.player_id,
    color: "B",
    score: 1 - ws,
    is_bye: false,
    played,
    pending: false,
  });

  white.score += ws;
  black.score += 1 - ws;
  white.gamesPlayed += 1;
  black.gamesPlayed += 1;
  white.whiteGames += 1;
  black.blackGames += 1;

  if (code === "1-0") {
    white.wins += 1;
    black.losses += 1;
  } else if (code === "0-1") {
    black.wins += 1;
    white.losses += 1;
  } else if (code === "0.5-0.5") {
    white.draws += 1;
    black.draws += 1;
  } else if (code === "forfeit_w") {
    black.wins += 1;
    white.losses += 1;
  } else if (code === "forfeit_b") {
    white.wins += 1;
    black.losses += 1;
  }
}
