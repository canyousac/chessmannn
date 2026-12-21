// Presentation metadata for Square AI answers. Browser-safe and pure.
//
// Blocks are derived on the server from the same public tool DTOs the model
// already received (no second data source, no raw rows). The UI renders them
// with native components instead of relying on model-formatted tables.

export type AIGameBlock =
  | { type: "bye"; board: number | null; player: string | null }
  | {
      type: "game";
      board: number | null;
      white: string | null;
      black: string | null;
      /** "1-0" | "0-1" | "½-½" | "unplayed" | null (not played yet) */
      result: string | null;
    };

export type AIStandingRow = {
  rank: number;
  name: string;
  points: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  rating?: number | null;
};

export type AIEventTournamentRow = {
  name: string;
  status?: string;
  totalRounds?: number;
  currentRound?: number | null;
  playerCount?: number;
};

type AIResponseBlockBase =
  | { kind: "standings"; title: string; rows: AIStandingRow[]; showRating: boolean; more: number }
  | { kind: "pairings"; round: number; status?: string; games: AIGameBlock[] }
  | {
      kind: "players";
      total: number;
      showRating: boolean;
      players: { name: string; rating?: number | null; withdrawn?: boolean }[];
      more: number;
    }
  | { kind: "rounds"; totalRounds: number; rounds: { round: number; status: string }[] }
  | { kind: "results"; rounds: { round: number; status?: string; games: AIGameBlock[] }[] }
  | {
      kind: "tournament";
      name: string;
      status?: string;
      totalRounds?: number;
      currentRound?: number | null;
      playerCount?: number;
      pairingSystem?: string | null;
    }
  | { kind: "event"; name: string; tournaments: AIEventTournamentRow[] };

/** `section` names the event tournament a block belongs to (event mode only). */
export type AIResponseBlock = AIResponseBlockBase & { section?: string };

export type AIToolCallRecord = { name: string; args: unknown; result: unknown };

const MAX_STANDINGS = 10;
const DEFAULT_STANDINGS = 5;
const MAX_PLAYERS = 12;
const MAX_BLOCKS = 2;
const MAX_EVENT_BLOCKS = 4;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function toGame(raw: unknown): AIGameBlock | null {
  if (!isRec(raw)) return null;
  const board = num(raw.board);
  if (raw.type === "bye") return { type: "bye", board, player: str(raw.player) };
  if (raw.type !== "game") return null;
  return {
    type: "game",
    board,
    white: str(raw.whitePlayer),
    black: str(raw.blackPlayer),
    result: str(raw.result),
  };
}

function standingsBlock(args: unknown, result: Rec): AIResponseBlockBase | null {
  const rows = arr(result.rows).filter(isRec);
  if (rows.length === 0) return null;
  const a = isRec(args) ? args : {};
  const filtered = typeof a.playerName === "string";
  const limit = num(a.limit);
  const cap = filtered ? MAX_STANDINGS : Math.min(limit ?? DEFAULT_STANDINGS, MAX_STANDINGS);
  const shown = rows.slice(0, cap).map((r) => ({
    rank: num(r.rank) ?? 0,
    name: str(r.name) ?? "Unknown player",
    points: num(r.points) ?? 0,
    played: num(r.played) ?? 0,
    wins: num(r.wins) ?? 0,
    draws: num(r.draws) ?? 0,
    losses: num(r.losses) ?? 0,
    ...("rating" in r ? { rating: num(r.rating) } : {}),
  }));
  const title = filtered
    ? "Standings"
    : shown.length === 1
      ? "Leader"
      : `Top ${shown.length} player${shown.length === 1 ? "" : "s"}`;
  return {
    kind: "standings",
    title,
    rows: shown,
    showRating: shown.some((r) => "rating" in r),
    more: Math.max(0, rows.length - shown.length),
  };
}

function blockFor(call: AIToolCallRecord): AIResponseBlock | null {
  const r = call.result;
  if (!isRec(r) || "error" in r || r.available === false) return null;
  const block = baseBlockFor(call, r);
  const section = str(r.tournament);
  return block && section ? { ...block, section } : block;
}

function baseBlockFor(call: AIToolCallRecord, r: Rec): AIResponseBlockBase | null {
  switch (call.name) {
    case "get_public_standings":
      return standingsBlock(call.args, r);
    case "get_public_pairings": {
      const games = arr(r.pairings)
        .map(toGame)
        .filter((g): g is AIGameBlock => !!g);
      const round = num(r.round);
      if (!games.length || round === null) return null;
      return { kind: "pairings", round, status: str(r.status) ?? undefined, games };
    }
    case "get_public_players": {
      const list = arr(r.players).filter(isRec);
      if (!list.length) return null;
      const players = list.slice(0, MAX_PLAYERS).map((p) => ({
        name: str(p.name) ?? "Unknown player",
        ...("rating" in p ? { rating: num(p.rating) } : {}),
        ...(p.withdrawn === true ? { withdrawn: true } : {}),
      }));
      return {
        kind: "players",
        total: num(r.matching) ?? list.length,
        showRating: players.some((p) => "rating" in p),
        players,
        more: Math.max(0, list.length - players.length),
      };
    }
    case "get_public_rounds": {
      const rounds = arr(r.rounds)
        .filter(isRec)
        .map((x) => ({ round: num(x.round) ?? 0, status: str(x.status) ?? "" }));
      if (!rounds.length) return null;
      return { kind: "rounds", totalRounds: num(r.totalRounds) ?? rounds.length, rounds };
    }
    case "get_public_results": {
      const rounds = arr(r.rounds)
        .filter(isRec)
        .map((x) => ({
          round: num(x.round) ?? 0,
          status: str(x.status) ?? undefined,
          games: [...arr(x.games), ...arr(x.byes)].map(toGame).filter((g): g is AIGameBlock => !!g),
        }))
        .filter((x) => x.games.length > 0)
        .slice(-3);
      return rounds.length ? { kind: "results", rounds } : null;
    }
    case "get_public_tournament": {
      const name = str(r.name);
      if (!name) return null;
      return {
        kind: "tournament",
        name,
        status: str(r.status) ?? undefined,
        totalRounds: num(r.totalRounds) ?? undefined,
        currentRound: num(r.currentRound),
        playerCount: num(r.playerCount) ?? undefined,
        pairingSystem: str(r.pairingSystem),
      };
    }
    case "get_public_event_summary": {
      const name = str(r.name);
      const tournaments = arr(r.tournaments)
        .filter(isRec)
        .map((t) => ({
          name: str(t.name) ?? "Tournament",
          status: str(t.status) ?? undefined,
          totalRounds: num(t.totalRounds) ?? undefined,
          currentRound: num(t.currentRound),
          playerCount: num(t.playerCount) ?? undefined,
        }));
      return name ? { kind: "event", name, tournaments } : null;
    }
    default:
      return null;
  }
}

/**
 * Picks the blocks to show: the latest successful call per tool, most specific
 * first. The tournament summary only appears when nothing richer was fetched.
 */
export function deriveResponseBlocks(calls: readonly AIToolCallRecord[]): AIResponseBlock[] {
  const latest = new Map<string, AIResponseBlock>();
  for (const call of calls) {
    const block = blockFor(call);
    if (block) {
      // Event mode keeps one block per tournament so comparisons show each side.
      const key = `${block.kind}:${block.section ?? ""}`;
      latest.delete(key);
      latest.set(key, block);
    }
  }
  const blocks = [...latest.values()];
  const rich = blocks.filter((b) => b.kind !== "tournament");
  const max = blocks.some((b) => b.section) ? MAX_EVENT_BLOCKS : MAX_BLOCKS;
  return (rich.length ? rich : blocks).slice(-max);
}

// ---- Chess-friendly formatting ---------------------------------------------

/** 2 → "2 pts", 1 → "1 pt", 0.5 → "½ pt", 1.5 → "1½ pts". */
export function formatPoints(points: number): string {
  const whole = Math.floor(points);
  const half = points - whole >= 0.5;
  const text = half ? (whole === 0 ? "½" : `${whole}½`) : String(whole);
  return `${text} ${points === 1 || points === 0.5 ? "pt" : "pts"}`;
}

/** Missing or zero ratings read as "Unrated". */
export function formatRating(rating: number | null | undefined): string {
  return typeof rating === "number" && rating > 0 ? String(rating) : "Unrated";
}

/** "1-0" → "1 — 0"; draws "½ — ½"; unplayed/not yet → "Not played". */
export function formatResult(result: string | null): string {
  if (result === "1-0") return "1 — 0";
  if (result === "0-1") return "0 — 1";
  if (result === "½-½") return "½ — ½";
  return "Not played";
}

/** Strip markdown tables when a native block already shows the data. */
export function stripMarkdownTables(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*\|.*\|\s*$/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
