// Square AI — deterministic contextual suggestion engine.
//
// Pure and browser-safe. Uses only the conversation already in chat state:
// the user's questions and the native blocks the server derived from the
// public tool results. No AI request, no fetch, no second data source.

import type { AIGameBlock, AIResponseBlock } from "@/lib/ai/blocks";

import type { ChessManagerAIMessage, PublicTournamentAIPage } from "./types";

export const MAX_SUGGESTIONS = 3;

export const INITIAL_SUGGESTIONS = ["Who is leading?", "Show top 5", "Who is undefeated?"];

export const PAGE_INITIAL_SUGGESTIONS: Record<PublicTournamentAIPage, readonly string[]> = {
  standings: ["Who is leading?", "Show top 5", "Who is undefeated?"],
  pairings: ["What are the current pairings?", "Who is playing on board 1?", "Who is leading?"],
  players: ["How many players are there?", "Who are the top-rated players?", "Who is leading?"],
};

export type SuggestionTopic =
  "chess" | "standings" | "player" | "round" | "pairings" | "results" | "general";

/* ------------------------------------------------------------------ */
/* Normalisation and duplicate detection                               */
/* ------------------------------------------------------------------ */

const STOP = new Set([
  "a",
  "an",
  "the",
  "me",
  "show",
  "please",
  "can",
  "you",
  "tell",
  "what",
  "whats",
  "whos",
  "is",
  "are",
  "of",
  "for",
  "in",
  "to",
  "players",
  "player",
  "list",
  "give",
  "who",
  "s",
  "now",
  "current",
  "currently",
  "all",
  "do",
  "does",
  "i",
  "see",
]);

const SYNONYMS: Record<string, string> = {
  leading: "lead",
  leader: "lead",
  leads: "lead",
  first: "lead",
  winning: "lead",
  standings: "standing",
  ranking: "standing",
  rankings: "standing",
  table: "standing",
  pairing: "pairings",
  matchups: "pairings",
  games: "game",
  results: "result",
  unbeaten: "undefeated",
  next: "next",
  plays: "play",
  playing: "play",
  points: "point",
  score: "point",
};

export function normalizeQuestion(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => SYNONYMS[t] ?? t)
    .filter((t) => !STOP.has(t));
  return [...new Set(tokens)];
}

export function isSameQuestion(a: string, b: string): boolean {
  const x = normalizeQuestion(a);
  const y = normalizeQuestion(b);
  if (x.length === 0 || y.length === 0) return a.trim().toLowerCase() === b.trim().toLowerCase();
  const ys = new Set(y);
  const shared = x.filter((t) => ys.has(t)).length;
  const min = Math.min(x.length, y.length);
  // One contains the other ("Show top 5" vs "Show me the top 5 players").
  if (shared === min && (min >= 2 || x.length === y.length)) return true;
  return shared / new Set([...x, ...y]).size >= 0.6;
}

/* ------------------------------------------------------------------ */
/* Knowledge gathered from tool-derived blocks                         */
/* ------------------------------------------------------------------ */

type Tri = boolean | null; // null = unknown

export type SuggestionKnowledge = {
  names: string[];
  leader: string | null;
  standingsKnown: boolean;
  playerCount: number | null;
  undefeated: Tri;
  hasBye: boolean;
  /** Rounds known to exist (published pairings/results or listed rounds). */
  rounds: Set<number>;
  /** A round exists that is not yet completed. */
  pendingRound: Tri;
  latestRound: number | null;
  /** Players with a known unplayed game in the newest known round. */
  pendingPlayers: Set<string>;
  /** True once the newest known round's games have been seen. */
  latestRoundGamesKnown: boolean;
};

const isDone = (status?: string) => !!status && /complet|finish/i.test(status);

function gameNames(g: AIGameBlock): string[] {
  return (g.type === "bye" ? [g.player] : [g.white, g.black]).filter((n): n is string => !!n);
}

export function collectKnowledge(messages: readonly ChessManagerAIMessage[]): SuggestionKnowledge {
  const k: SuggestionKnowledge = {
    names: [],
    leader: null,
    standingsKnown: false,
    playerCount: null,
    undefeated: null,
    hasBye: false,
    rounds: new Set(),
    pendingRound: null,
    latestRound: null,
    pendingPlayers: new Set(),
    latestRoundGamesKnown: false,
  };
  const names = new Set<string>();
  const roundGames = new Map<number, AIGameBlock[]>();
  const roundStatus = new Map<number, string>();
  let totalRounds: number | null = null;

  const addGames = (round: number, status: string | undefined, games: AIGameBlock[]) => {
    k.rounds.add(round);
    if (status) roundStatus.set(round, status);
    roundGames.set(round, games);
    for (const g of games) {
      gameNames(g).forEach((n) => names.add(n));
      if (g.type === "bye") k.hasBye = true;
    }
  };

  for (const m of messages) {
    for (const b of (m.blocks ?? []) as AIResponseBlock[]) {
      switch (b.kind) {
        case "standings": {
          b.rows.forEach((r) => names.add(r.name));
          const top = b.rows.find((r) => r.rank === 1);
          if (top) k.leader = top.name;
          if (b.title !== "Standings" || b.rows.length > 1) {
            k.standingsKnown = true;
            const unbeaten = b.rows.some((r) => r.played > 0 && r.losses === 0);
            // Only a complete table can prove nobody is undefeated.
            k.undefeated = unbeaten ? true : b.more === 0 ? false : k.undefeated;
          }
          break;
        }
        case "players":
          b.players.forEach((p) => names.add(p.name));
          k.playerCount = b.total;
          break;
        case "pairings":
          addGames(b.round, b.status, b.games);
          break;
        case "results":
          b.rounds.forEach((r) => addGames(r.round, r.status ?? "completed", r.games));
          break;
        case "rounds":
          totalRounds = b.totalRounds;
          b.rounds.forEach((r) => {
            k.rounds.add(r.round);
            roundStatus.set(r.round, r.status);
          });
          break;
        case "tournament":
          if (b.playerCount != null) k.playerCount = b.playerCount;
          if (b.totalRounds != null) totalRounds = b.totalRounds;
          if (b.currentRound != null) for (let r = 1; r <= b.currentRound; r++) k.rounds.add(r);
          break;
      }
    }
  }

  k.names = [...names];
  if (k.rounds.size) {
    k.latestRound = Math.max(...k.rounds);
    const statuses = [...k.rounds].map((r) => roundStatus.get(r));
    if (statuses.some((s) => s !== undefined && !isDone(s))) k.pendingRound = true;
    else if (statuses.every((s) => s !== undefined)) k.pendingRound = false;
  }
  if (k.pendingRound === false && totalRounds != null && k.latestRound != null) {
    // All published rounds done; a further round may still come, but it is not generated.
    k.pendingRound = false;
  }
  const latestGames = k.latestRound != null ? roundGames.get(k.latestRound) : undefined;
  if (latestGames) {
    k.latestRoundGamesKnown = true;
    for (const g of latestGames)
      if (g.type === "game" && g.result === null)
        gameNames(g).forEach((n) => k.pendingPlayers.add(n));
  }
  return k;
}

/* ------------------------------------------------------------------ */
/* Topic + player detection                                            */
/* ------------------------------------------------------------------ */

const CHESS_TERMS =
  /\b(fork|pin|pins|skewer|castl\w*|en passant|checkmate|stalemate|gambit|opening|endgame|promotion|discovered|zugzwang|blunder|tactic\w*|elo|rating system|swiss)\b/i;

export function detectTopic(question: string, playerMentioned: boolean): SuggestionTopic {
  const q = question.toLowerCase();
  if (/\b(what is|whats|what's|explain|how does|define)\b/.test(q) && CHESS_TERMS.test(q))
    return "chess";
  if (playerMentioned) return "player";
  if (/\bround\s*\d+\b|\bhappened\b/.test(q)) return "round";
  if (/\bpair|\bboard\b|\bbye\b|\bmatch\s?ups?\b|\bplaying\b/.test(q)) return "pairings";
  if (/\bresults?\b|\bwho won\b|\boutcome/.test(q)) return "results";
  if (/\blead|\btop\b|\bstanding|\brank|\bundefeated|\bunbeaten|\btable\b|\bwinning/.test(q))
    return "standings";
  if (CHESS_TERMS.test(q)) return "chess";
  return "general";
}

export function findPlayer(question: string, names: readonly string[]): string | null {
  const q = ` ${question.toLowerCase().replace(/[^a-z0-9\s]/g, " ")} `;
  const byLength = [...names].sort((a, b) => b.length - a.length);
  for (const n of byLength) if (q.includes(` ${n.toLowerCase()} `)) return n;
  for (const n of byLength) {
    const first = n.split(/\s+/)[0]?.toLowerCase();
    if (first && first.length > 2 && q.includes(` ${first} `)) return n;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

const CHESS_FOLLOWUPS: { match: RegExp; next: string }[] = [
  { match: /fork/i, next: "What is a pin?" },
  { match: /\bpin/i, next: "What is a skewer?" },
  { match: /skewer/i, next: "What is a fork?" },
  { match: /castl/i, next: "What is en passant?" },
  { match: /en passant/i, next: "What is castling?" },
  { match: /swiss/i, next: "How are tiebreaks decided?" },
];

export function getContextualSuggestions({
  conversationHistory,
  currentPage,
}: {
  conversationHistory: readonly ChessManagerAIMessage[];
  currentPage?: PublicTournamentAIPage;
}): string[] {
  const initial = currentPage ? PAGE_INITIAL_SUGGESTIONS[currentPage] : INITIAL_SUGGESTIONS;
  const userQuestions = conversationHistory.filter((m) => m.role === "user").map((m) => m.content);
  const latest = userQuestions.at(-1);
  if (!latest) return initial.slice(0, MAX_SUGGESTIONS);

  const k = collectKnowledge(conversationHistory);
  const player = findPlayer(latest, k.names);
  const topic = detectTopic(latest, !!player);
  const focus = player ?? k.leader;

  const canUndefeated = k.undefeated !== false;
  const canNextOpponent = (name: string): boolean => {
    if (k.pendingRound === false) return false;
    if (k.latestRoundGamesKnown) return k.pendingPlayers.has(name);
    return true;
  };
  const roundAsked = Number(/\bround\s*(\d+)/i.exec(latest)?.[1] ?? NaN);
  const nextRoundNo = Number.isFinite(roundAsked) ? roundAsked + 1 : null;

  const out: string[] = [];
  const push = (s: string | null | false | undefined) => {
    if (s) out.push(s);
  };

  switch (topic) {
    case "chess": {
      push("Show me an example");
      push("Explain it simply");
      push(CHESS_FOLLOWUPS.find((f) => f.match.test(latest))?.next ?? "What is a fork?");
      break;
    }
    case "standings":
      push(canUndefeated && "Who is undefeated?");
      if (focus) {
        push(canNextOpponent(focus) && `Who does ${focus} play next?`);
        push(`Show ${focus}'s results`);
      }
      push("Who is leading?");
      push((k.playerCount ?? Infinity) > 5 && "Show top 5");
      break;
    case "player":
      if (player) {
        push(`Show ${player}'s results`);
        push(`How many points does ${player} have?`);
        push(canNextOpponent(player) && `Who does ${player} play next?`);
      }
      push("Who is leading?");
      push(canUndefeated && "Who is undefeated?");
      break;
    case "round":
      push("Who is leading now?");
      push(
        nextRoundNo != null && k.rounds.has(nextRoundNo) && `Show round ${nextRoundNo} pairings`,
      );
      push(canUndefeated && "Who is undefeated?");
      push(k.hasBye && "Who has a bye?");
      push("Show current standings");
      break;
    case "pairings":
      push("Who is leading?");
      push(k.hasBye && "Who has a bye?");
      push("Show the results");
      push(canUndefeated && "Who is undefeated?");
      break;
    case "results":
      push("Show current standings");
      push(canUndefeated && "Who is undefeated?");
      push(k.pendingRound === true && "What happens in the next round?");
      push(k.leader && `Show ${k.leader}'s results`);
      break;
    case "general":
      push(k.leader && `Show ${k.leader}'s results`);
      break;
  }
  // General tournament fallback (chess topics stay chess-only).
  if (topic !== "chess")
    for (const s of initial) push(s === "Who is undefeated?" ? canUndefeated && s : s);

  const result: string[] = [];
  for (const s of out) {
    if (result.length >= MAX_SUGGESTIONS) break;
    if (result.some((r) => isSameQuestion(r, s))) continue;
    if (userQuestions.some((q) => isSameQuestion(q, s))) continue;
    result.push(s);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Event mode                                                          */
/* ------------------------------------------------------------------ */

export type EventSuggestionTournament = { name: string; status: string };

const normName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The event tournament named in a question, if exactly one matches. */
export function findEventTournament(
  question: string,
  tournaments: readonly EventSuggestionTournament[],
): EventSuggestionTournament | null {
  const q = ` ${normName(question)} `;
  const hits = tournaments.filter((t) => normName(t.name) && q.includes(` ${normName(t.name)} `));
  return hits.length === 1 ? hits[0]! : null;
}

/**
 * Deterministic event suggestions from the latest question and the event's
 * actual tournaments. Only names tournaments that belong to the event; never
 * repeats a question the visitor already asked.
 */
export function getEventSuggestions({
  conversationHistory,
  tournaments,
}: {
  conversationHistory: readonly ChessManagerAIMessage[];
  tournaments: readonly EventSuggestionTournament[];
}): string[] {
  const multi = tournaments.length > 1;
  const running = tournaments.filter((t) => !isDone(t.status));
  const done = tournaments.filter((t) => isDone(t.status));
  const first = running[0] ?? tournaments[0];
  const initial = [
    "Summarize this event",
    multi ? "Which tournaments are running?" : null,
    multi ? "Which tournament has the most players?" : first && `Who is leading in ${first.name}?`,
  ];

  const userQuestions = conversationHistory.filter((m) => m.role === "user").map((m) => m.content);
  const latest = userQuestions.at(-1);
  const out: (string | null | false | undefined)[] = [];

  if (!latest) out.push(...initial);
  else {
    const named = findEventTournament(latest, tournaments);
    const other =
      tournaments.find((t) => t !== named && t === (done[0] ?? tournaments[0])) ??
      tournaments.find((t) => t !== named);
    if (/compar|\bboth\b|versus|\bvs\b/i.test(latest)) {
      out.push(
        multi &&
          (tournaments.length === 2
            ? "Show the full standings for both tournaments"
            : "Show the full standings for all tournaments"),
        multi && "Which tournament has more players?",
        multi && "Which tournaments have finished?",
      );
    } else if (named) {
      const finished = isDone(named.status);
      if (/lead|top|standing|rank|winner|first/i.test(latest)) {
        out.push(
          !finished && "Who does the leader play next?",
          `Show ${named.name}'s standings`,
          multi && "Compare the tournament leaders",
        );
      } else {
        out.push(
          `Who is leading in ${named.name}?`,
          `Show ${named.name}'s standings`,
          multi && "Compare the tournament leaders",
        );
      }
      out.push(other && `Who is leading in ${other.name}?`);
    } else if (/summar|overview|how many|running|complet|finish|tournaments/i.test(latest)) {
      out.push(
        multi && running.length > 0 && "Which tournaments are still running?",
        first && `Who is leading in ${first.name}?`,
        done[0] && `Show ${done[0].name}'s final standings`,
        multi && "Compare the tournament leaders",
      );
    }
    out.push(...initial);
  }

  const result: string[] = [];
  for (const s of out) {
    if (!s || result.length >= MAX_SUGGESTIONS) continue;
    if (result.some((r) => isSameQuestion(r, s))) continue;
    if (userQuestions.some((q) => isSameQuestion(q, s))) continue;
    result.push(s);
  }
  return result;
}
