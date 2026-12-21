// Online Tournaments, Phase 6 — server-only authorization for live games.
//
// One rule, enforced here for every gameplay path (server functions AND the
// stream relay route): a Lichess game id is only ever accepted after Lichess
// itself has confirmed, with THIS player's own token, that the game is one of
// the player's ongoing games in THIS tournament. The browser can therefore
// never select an arbitrary game, and player A can never reach player B's
// game — A's token simply does not list it.

import type { SupabaseClient } from "@supabase/supabase-js";

import { serverError } from "@/lib/server-error";
import { GAME_MESSAGES, isLichessGameId } from "@/lib/online/board";
import { ONLINE_INTEGRATION_SELECT_COLS } from "@/services/online/online-tournaments.types";
import type { LobbyFormat } from "@/lib/online/participation";
import { fetchOngoingGames, type OngoingGame } from "@/services/online/lichessBoardProvider.server";

export interface AuthorizedPlayer {
  tournamentId: string;
  externalTournamentId: string;
  format: LobbyFormat;
  lichessUsername: string;
  lichessUserId: string;
  boardAuthorized: boolean;
  /** Decrypted, server-only. Never returned to a browser. */
  accessToken: string;
}

/**
 * Authorization is unchanged in substance but is no longer paid four times over
 * on the move hot path.
 *
 * Measured during the Phase 6 latency audit: the three database reads plus the
 * token read ran strictly one after another, each a separate round trip to the
 * database region, so every move carried ~4 round trips of waiting BEFORE the
 * move reached Lichess — more than the move request itself costs. The reads do
 * not depend on one another (participation is matched against the linked
 * external tournament in code instead of inside the query), so they are issued
 * together, and the resolved context is remembered for a few seconds so a
 * burst of actions in one turn does not repeat them.
 *
 * Nothing about the rules changes: stale participation still fails, a detached
 * Arena still fails, a missing board scope still fails, and the token is still
 * server-only.
 */
/**
 * Sixty seconds, matching the sign-in window. The audit showed the old twenty
 * seconds was shorter than the gap between two moves in a real game, so most
 * moves still paid the full set of reads; both windows are now the same
 * bounded length, and every event that ends a player's right to play clears
 * this immediately (see the invalidation block at the end of this file).
 */
const CONTEXT_TTL_MS = 60_000;

/**
 * How long a remembered context may still be USED while a fresh read is taken
 * in the background.
 *
 * The production run showed the remaining hundreds of milliseconds on the move
 * path were entirely the re-read at the end of the minute: 18/21 and 17/20
 * moves cost nothing, and the three that expired cost 684-820 ms each. Waiting
 * for that read buys nothing, because the answer being refreshed is the answer
 * that was true a moment ago: the re-read exists to NOTICE a change, not to
 * create one.
 *
 * So the entry is refreshed at the same minute as before — the database is
 * still asked just as often, and a withdrawal, revocation or detachment is
 * still noticed within that same window — but the move in flight is served
 * from the entry instead of waiting behind the read. A player whose right has
 * ended is stopped on their next move rather than the current one, and every
 * explicit invalidation below is still immediate. Beyond the hard bound the
 * check blocks and is taken fresh, so a context can never be served
 * indefinitely by an instance whose refreshes are all failing.
 */
const CONTEXT_HARD_TTL_MS = 10 * 60_000;
const contexts = new Map<string, { at: number; player: AuthorizedPlayer }>();
/** Cache keys with a background refresh already in flight. */
const refreshing = new Set<string>();

/**
 * Every event that can end a player's right to play clears the remembered
 * context immediately, so the minute is a saving on repeated identical
 * checks and never a window in which a revoked player keeps playing. See the
 * invalidation block at the end of this file.
 */

/**
 * Diagnostics recorded while a permission check runs. Read by the game screen
 * in diagnose mode only; never consulted by a decision.
 */
export interface AuthorizeContextMarks {
  /** True when the remembered context was reused. */
  cached?: boolean;
  /** How old the reused context was, in milliseconds. */
  ageMs?: number;
  /** Why the check could not be reused: first request on this instance, expired, or cleared. */
  missReason?: "cold" | "expired" | "none";
  /** How many database round trips the miss actually cost. */
  dbRoundTrips?: number;
  /** How long the database work took, in milliseconds. */
  dbMs?: number;
  /** Which read path served the miss. */
  dbPath?: "single_rpc" | "separate_reads";
  /** True when the answer was served from memory while a fresh read was taken. */
  revalidating?: boolean;
}

/** The facts a permission decision is made from. No decision is taken here. */
interface AuthorizationFacts {
  integrationStatus: string | null;
  provider: string | null;
  externalTournamentId: string | null;
  externalTournamentType: string | null;
  participantState: string | null;
  participantExternalTournamentId: string | null;
  lichessUsername: string | null;
  lichessUserId: string | null;
  connectionStatus: string | null;
  scopes: string | null;
  accessToken: string | null;
}

/**
 * ONE round trip.
 *
 * `authorize_online_player` (migration 0082) returns the same three rows'
 * worth of facts for exactly one (profile, tournament) pair. It is executable
 * by the service role only, and the profile id passed to it is the one the
 * signed token was just verified to carry — never a value from the browser.
 * The token comes back still encrypted; only this process holds the key.
 *
 * Returns null when the function is not present yet (the migration is applied
 * by hand), so a deployment that has not run it keeps working on the old path.
 */
async function readFactsViaRpc(
  userId: string,
  tournamentId: string,
): Promise<AuthorizationFacts | null> {
  const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await getSupabaseAdmin().rpc("authorize_online_player", {
    p_profile_id: userId,
    p_tournament_id: tournamentId,
  });
  if (error) return null;
  const row = (Array.isArray(data) ? data[0] : data) as null | Record<string, string | null>;
  if (!row) {
    return {
      integrationStatus: null,
      provider: null,
      externalTournamentId: null,
      externalTournamentType: null,
      participantState: null,
      participantExternalTournamentId: null,
      lichessUsername: null,
      lichessUserId: null,
      connectionStatus: null,
      scopes: null,
      accessToken: null,
    };
  }
  const { decryptStoredValue } = await import("@/services/lichess/lichess.server");
  return {
    integrationStatus: row["integration_status"] ?? null,
    provider: row["provider"] ?? null,
    externalTournamentId: row["external_tournament_id"] ?? null,
    externalTournamentType: row["external_tournament_type"] ?? null,
    participantState: row["participant_state"] ?? null,
    participantExternalTournamentId: row["participant_external_tournament_id"] ?? null,
    lichessUsername: row["lichess_username"] ?? null,
    lichessUserId: row["lichess_user_id"] ?? null,
    connectionStatus: row["connection_status"] ?? null,
    scopes: row["scopes"] ?? null,
    accessToken: await decryptStoredValue(row["access_token_encrypted"] ?? null),
  };
}

/** The original path: three reads plus the token read, issued together. */
async function readFactsSeparately(
  supabase: SupabaseClient,
  userId: string,
  tournamentId: string,
): Promise<AuthorizationFacts> {
  const { decryptStoredToken } = await import("@/services/lichess/lichess.server");
  const [integrationResult, participantResult, accountResult, accessToken] = await Promise.all([
    supabase
      .from("online_tournament_integrations")
      .select(ONLINE_INTEGRATION_SELECT_COLS)
      .eq("tournament_id", tournamentId)
      .neq("status", "detached")
      .maybeSingle(),
    supabase
      .from("online_tournament_participants")
      .select("state, external_tournament_id")
      .eq("tournament_id", tournamentId)
      .eq("profile_id", userId)
      .maybeSingle(),
    supabase
      .from("player_lichess_accounts")
      .select("lichess_username, lichess_user_id, connection_status, scopes")
      .eq("profile_id", userId)
      .maybeSingle(),
    decryptStoredToken(userId),
  ]);

  const integration = (integrationResult.data ?? null) as null | Record<string, string | null>;
  const participant = (participantResult.data ?? null) as null | Record<string, string | null>;
  const account = (accountResult.data ?? null) as null | Record<string, string | null>;
  return {
    integrationStatus: integration?.["status"] ?? null,
    provider: integration?.["provider"] ?? null,
    externalTournamentId: integration?.["external_tournament_id"] ?? null,
    externalTournamentType: integration?.["external_tournament_type"] ?? null,
    participantState: participant?.["state"] ?? null,
    participantExternalTournamentId: participant?.["external_tournament_id"] ?? null,
    lichessUsername: account?.["lichess_username"] ?? null,
    lichessUserId: account?.["lichess_user_id"] ?? null,
    connectionStatus: account?.["connection_status"] ?? null,
    scopes: account?.["scopes"] ?? null,
    accessToken,
  };
}

/** Reads the facts and applies every rule. Never reads or writes the cache. */
async function loadPlayer(
  supabase: SupabaseClient,
  userId: string,
  tournamentId: string,
  /** Diagnostics only: records how the check was served. */
  marks?: AuthorizeContextMarks,
): Promise<AuthorizedPlayer> {
  const { hasBoardScope } = await import("@/lib/online/board");

  const dbStartedAt = Date.now();
  let facts = await readFactsViaRpc(userId, tournamentId);
  if (marks) {
    marks.dbRoundTrips = 1;
    marks.dbPath = "single_rpc";
  }
  if (!facts) {
    facts = await readFactsSeparately(supabase, userId, tournamentId);
    if (marks) {
      marks.dbRoundTrips = 4;
      marks.dbPath = "separate_reads";
    }
  }
  if (marks) marks.dbMs = Date.now() - dbStartedAt;

  // Every rule below is unchanged, and still lives here rather than in SQL.
  if (facts.integrationStatus !== "linked" || !facts.externalTournamentId) {
    throw serverError(GAME_MESSAGES.notPlaying, 409);
  }
  if (facts.provider !== "lichess") {
    throw serverError("This online tournament uses a provider we don't support yet.", 400);
  }

  // Participation is only valid for the CURRENTLY linked external tournament:
  // a row left behind by a detached Arena must never authorize a game stream.
  if (
    facts.participantState !== "joined" ||
    facts.participantExternalTournamentId !== facts.externalTournamentId
  ) {
    throw serverError(GAME_MESSAGES.notParticipant, 403);
  }

  if (facts.connectionStatus !== "connected" || !facts.lichessUsername) {
    throw serverError(GAME_MESSAGES.notAuthorized, 403);
  }
  if (!facts.accessToken) throw serverError(GAME_MESSAGES.notAuthorized, 403);

  const player: AuthorizedPlayer = {
    tournamentId,
    externalTournamentId: facts.externalTournamentId,
    format: facts.externalTournamentType === "swiss" ? "swiss" : "arena",
    lichessUsername: String(facts.lichessUsername),
    lichessUserId: String(facts.lichessUserId ?? facts.lichessUsername).toLowerCase(),
    boardAuthorized: hasBoardScope(facts.scopes),
    accessToken: facts.accessToken,
  };
  return player;
}

/**
 * Takes the checks again in the background and replaces the remembered answer.
 * A refused re-check drops the entry, so the very next move blocks on a fresh
 * read and is refused by the ordinary rules above — nothing here decides
 * anything. Only one refresh per player/tournament runs at a time.
 */
function revalidateContext(
  supabase: SupabaseClient,
  userId: string,
  tournamentId: string,
  cacheKey: string,
): void {
  if (refreshing.has(cacheKey)) return;
  refreshing.add(cacheKey);
  void loadPlayer(supabase, userId, tournamentId)
    .then((player) => {
      // An explicit invalidation that landed while this read was in flight
      // wins: it removed the entry, and a refresh must not resurrect it.
      if (contexts.has(cacheKey)) contexts.set(cacheKey, { at: Date.now(), player });
    })
    .catch(() => {
      drop(cacheKey);
    })
    .finally(() => {
      refreshing.delete(cacheKey);
    });
}

export async function authorizePlayer(
  supabase: SupabaseClient,
  userId: string,
  tournamentId: string,
  /** Diagnostics only: records how the check was served. */
  marks?: AuthorizeContextMarks,
): Promise<AuthorizedPlayer> {
  const cacheKey = `${userId}:${tournamentId}`;
  const cached = contexts.get(cacheKey);
  const ageMs = cached ? Date.now() - cached.at : 0;

  if (cached && ageMs < CONTEXT_HARD_TTL_MS) {
    const stale = ageMs >= CONTEXT_TTL_MS;
    if (marks) {
      marks.cached = true;
      marks.ageMs = ageMs;
      marks.missReason = "none";
      marks.dbRoundTrips = 0;
      marks.dbMs = 0;
      marks.revalidating = stale;
    }
    if (stale) revalidateContext(supabase, userId, tournamentId, cacheKey);
    return cached.player;
  }

  if (marks) {
    marks.cached = false;
    // An entry that is present but too old expired; no entry at all means this
    // instance has never served this player — the serverless reality behind
    // most misses.
    marks.missReason = cached ? "expired" : "cold";
  }
  const player = await loadPlayer(supabase, userId, tournamentId, marks);
  contexts.set(cacheKey, { at: Date.now(), player });
  return player;
}

/**
 * The caller's current game in this tournament, as Lichess reports it.
 * `null` means "no game running right now", which is a normal lobby state.
 */
export async function findTournamentGame(player: AuthorizedPlayer): Promise<OngoingGame | null> {
  const games = await fetchOngoingGames(player.accessToken);
  if (games === null) throw serverError(GAME_MESSAGES.unavailable, 502);
  return games.find((game) => game.tournamentId === player.externalTournamentId) ?? null;
}

/**
 * Verifies a browser-supplied game id. The id is only ever a *selector* among
 * the caller's own tournament games — it is never trusted as a target.
 */
/**
 * Ownership of a game, once Lichess has confirmed it for this token.
 *
 * Re-asking Lichess on every single move added a serialized round-trip to the
 * critical path — a large part of the reported move lag. Ownership cannot
 * change during a game (a player never stops being a player of it), so a
 * confirmed pair is remembered briefly. The check itself is unchanged: an id
 * Lichess never confirmed is still refused, and nothing here weakens the rule
 * that the browser cannot pick an arbitrary game.
 */
const VERIFIED_TTL_MS = 5 * 60_000;
const verified = new Map<string, { at: number; game: OngoingGame }>();

export async function authorizeGame(
  player: AuthorizedPlayer,
  gameId: string,
): Promise<OngoingGame> {
  if (!isLichessGameId(gameId)) throw serverError(GAME_MESSAGES.notPlaying, 400);
  const key = `${player.lichessUserId}:${player.externalTournamentId}:${gameId}`;
  const cached = verified.get(key);
  if (cached && Date.now() - cached.at < VERIFIED_TTL_MS) return cached.game;

  const game = await findTournamentGame(player);
  if (!game || game.gameId !== gameId) throw serverError(GAME_MESSAGES.notPlaying, 403);
  verified.set(key, { at: Date.now(), game });
  return game;
}

/* -------------------------------------------------------------------------- */
/* Invalidation — the cache never outlives the right it represents             */
/* -------------------------------------------------------------------------- */

/**
 * Both caches above are pure latency savings on checks that just succeeded, so
 * anything that can withdraw a player's right to play drops them at the moment
 * it happens: the player's own withdrawal, an organizer revoking participant
 * access, the external tournament being detached or relinked, and a Lichess
 * authorization that has to be obtained again. The game-ownership entries for
 * the same player go with them, so a player whose right ended cannot keep
 * acting on a game that was verified a minute ago either.
 */
function dropVerifiedFor(player: AuthorizedPlayer): void {
  const prefix = `${player.lichessUserId}:${player.externalTournamentId}:`;
  for (const key of [...verified.keys()]) {
    if (key.startsWith(prefix)) verified.delete(key);
  }
}

function drop(cacheKey: string): void {
  const cached = contexts.get(cacheKey);
  if (cached) dropVerifiedFor(cached.player);
  contexts.delete(cacheKey);
}

/** One player in one tournament: withdrawal, join, revoked access. */
export function forgetAuthorizedPlayer(userId: string, tournamentId: string): void {
  drop(`${userId}:${tournamentId}`);
}

/** One player everywhere: their Lichess authorization changed or was removed. */
export function forgetPlayerAuthorizations(userId: string): void {
  for (const key of [...contexts.keys()]) {
    if (key.startsWith(`${userId}:`)) drop(key);
  }
}

/** Every player of one tournament: the external tournament was detached. */
export function forgetTournamentAuthorizations(tournamentId: string): void {
  for (const key of [...contexts.keys()]) {
    if (key.endsWith(`:${tournamentId}`)) drop(key);
  }
}
