// Online Tournaments, Phase 6 correction — Arena pairing presence, pure rules.
//
// Browser-safe on purpose (the waiting screen imports the copy and the cadence),
// holds no credentials, performs no I/O and never touches a token.
//
// WHY THIS EXISTS
// ---------------
// Joining an Arena through the API put players in the participant list but did
// not make Lichess consider them for immediate pairing: until they opened the
// Lichess tournament page, Lichess had no "presence" signal for them. The
// official Arena join endpoint solves exactly this:
//
//   POST /api/tournament/{id}/join     scope tournament:write
//     pairMeAsap=true
//
// Per the official specification
// (https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/tags/
//  arenatournaments/api-tournament-id-join.yaml):
//   - when the tournament has started, `pairMeAsap` attempts to pair the user
//     even if they are not connected to the tournament page;
//   - the pairing intent expires after one minute;
//   - calling the join endpoint again extends the waiting period.
//
// Swiss has no such parameter and is deliberately left untouched.

import type { LobbyFormat } from "@/lib/online/participation";

/* -------------------------------------------------------------------------- */
/* Join body — format aware                                                    */
/* -------------------------------------------------------------------------- */

/** The documented Arena-only join parameter. */
export const PAIR_ME_ASAP_PARAM = "pairMeAsap";

/**
 * The form body for one join request.
 *
 * `pairMeAsap` is an Arena-only, *started*-Arena-only parameter: the official
 * specification defines it as "attempt to pair the user even if they are not
 * connected to the tournament page", which only means anything once pairing is
 * running. A plain registration before the start therefore sends an empty
 * body, and Swiss never sends the parameter at all.
 */
export function joinBodyParams(
  format: LobbyFormat,
  options: { pairMeAsap?: boolean } = {},
): URLSearchParams {
  const params = new URLSearchParams();
  if (format === "arena" && options.pairMeAsap === true) {
    params.set(PAIR_ME_ASAP_PARAM, "true");
  }
  return params;
}

/* -------------------------------------------------------------------------- */
/* Renewal cadence                                                             */
/* -------------------------------------------------------------------------- */

/** Documented lifetime of the pairing intent. */
export const PAIR_ME_ASAP_EXPIRY_MS = 60_000;

/**
 * How often the intent is renewed while a player is actively waiting.
 *
 * Comfortably inside the documented one-minute expiry, and never a tight loop:
 * one request per interval, serialized with every other Lichess call in the
 * process.
 */
export const PAIRING_RENEWAL_INTERVAL_MS = 45_000;

/** Official guidance after HTTP 429: stand down for a full minute. */
export const LICHESS_RATE_LIMIT_COOLDOWN_MS = 60_000;

/** Guards the constant against drifting outside the documented safety window. */
export function renewalFitsExpiry(
  intervalMs: number = PAIRING_RENEWAL_INTERVAL_MS,
  expiryMs: number = PAIR_ME_ASAP_EXPIRY_MS,
): boolean {
  return intervalMs >= 40_000 && intervalMs <= 50_000 && intervalMs < expiryMs;
}

/* -------------------------------------------------------------------------- */
/* Renewal outcome                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Every reason the server may tell the client to stop renewing. The client
 * never decides this for itself — it only obeys.
 */
export const PAIRING_STOP_REASONS = [
  /** Lichess paired the player; the game screen takes over. */
  "game_found",
  /** The player withdrew. */
  "withdrawn",
  /** No confirmed participation any more. */
  "not_joined",
  /** The Arena is over. */
  "tournament_finished",
  /** Lichess refuses joins for this tournament right now. */
  "tournament_closed",
  /** Swiss, or any non-Arena format: `pairMeAsap` does not apply. */
  "not_arena",
  /** The grant no longer carries `tournament:write`. */
  "not_authorized",
  /** HTTP 429 — stop and let the player retry deliberately. */
  "rate_limited",
] as const;
export type PairingStopReason = (typeof PAIRING_STOP_REASONS)[number];

export function isPairingStopReason(value: unknown): value is PairingStopReason {
  return PAIRING_STOP_REASONS.includes(value as PairingStopReason);
}

/**
 * One renewal tick, as the server reports it.
 *
 * `waiting`   — intent renewed (or the Arena has not started yet); keep waiting.
 * `in_flight` — a renewal for this player is already running; do nothing.
 * `stopped`   — stop renewing, for `reason`.
 */
export type PairingTick =
  | { status: "waiting"; nextRenewalInMs: number; started: boolean; renewed: boolean }
  | { status: "in_flight"; nextRenewalInMs: number }
  | { status: "stopped"; reason: PairingStopReason; gameId: string | null };

/** Should the client schedule another tick? Pure, so both sides agree. */
export function shouldKeepRenewing(tick: PairingTick): boolean {
  return tick.status !== "stopped";
}

/* -------------------------------------------------------------------------- */
/* Copy                                                                        */
/* -------------------------------------------------------------------------- */

export const PAIRING_LABELS = {
  searching: "Looking for your next game",
  searchingHint:
    "You're in the tournament and Lichess is pairing you. Stay on this page — your game opens here automatically. You don't need to visit Lichess.",
  notStarted: "The tournament hasn't started yet. Your game will open here as soon as it does.",
} as const;

export const PAIRING_STOP_MESSAGES: Record<PairingStopReason, string> = {
  game_found: "You've been paired. Opening your game…",
  withdrawn: "You're no longer in this tournament.",
  not_joined: "Join the tournament from the lobby first.",
  tournament_finished: "This tournament has finished.",
  tournament_closed: "This tournament isn't pairing players right now.",
  not_arena: "This tournament pairs on its own schedule. Your game opens here when it starts.",
  not_authorized: "Allow ChessManager to join tournaments on your Lichess account, then try again.",
  rate_limited: "Lichess is busy right now. Try again in a minute.",
};

export function describePairingStop(reason: PairingStopReason): string {
  return PAIRING_STOP_MESSAGES[reason];
}

/**
 * Automatic entry into the live game (no "Go to game" button).
 *
 * `serverGameId` is ONLY the id the server discovered for the authenticated
 * player's own ongoing game; the browser never supplies one. Navigation happens
 * once per game: a game already entered in this tab is never entered again, so
 * a manual return to the lobby, a finished game or a stale id cannot loop.
 */
export function shouldAutoEnterGame(
  serverGameId: string | null | undefined,
  alreadyEntered: ReadonlySet<string>,
): boolean {
  return (
    typeof serverGameId === "string" && serverGameId.length > 0 && !alreadyEntered.has(serverGameId)
  );
}

export const autoEnterStorageKey = (tournamentId: string) => `cm:auto-entered:${tournamentId}`;

/* -------------------------------------------------------------------------- */
/* Arena start countdown (derived from Lichess `startsAt` only)                */
/* -------------------------------------------------------------------------- */

export const START_COUNTDOWN_LABELS = {
  startsIn: "Starts in",
  startsAt: "Starts at",
} as const;

/**
 * Milliseconds until the Arena starts, or null when no countdown should show:
 * the Arena is not in Lichess' "created" phase, the start time is unknown, or
 * it has already passed. Recomputed from the absolute Lichess timestamp on
 * every tick, so a refresh or reopen always shows the true remaining time.
 */
export function startCountdownMs(
  phase: string | null | undefined,
  startsAt: string | null | undefined,
  now: number,
): number | null {
  if (phase !== "created" || !startsAt) return null;
  const at = Date.parse(startsAt);
  if (!Number.isFinite(at)) return null;
  const remaining = at - now;
  return remaining > 0 ? remaining : null;
}

/** "14:59" (or "1:02:03" past an hour). Rounds up so 0:00 is never shown early. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
