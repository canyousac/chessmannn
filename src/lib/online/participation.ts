// Online Tournaments, Phase 5 — pure lobby rules.
//
// Browser-safe on purpose (the lobby imports the copy), holds no credentials,
// performs no I/O and never touches a token. Every decision that must be
// identical on the server and in the UI lives here so the two cannot drift.
//
// Official endpoints this phase talks to (https://lichess-org.github.io/api/):
//   Arena: GET /api/tournament/{id}
//          POST /api/tournament/{id}/join      scope tournament:write
//          POST /api/tournament/{id}/withdraw  scope tournament:write
//   Swiss: GET /api/swiss/{id}
//          POST /api/swiss/{id}/join           scope tournament:write
//          POST /api/swiss/{id}/withdraw       scope tournament:write
// Nothing gameplay-related (board, moves, clocks, streams) belongs in Phase 5.

import { parseScopes } from "@/lib/lichess/provisioning";

/* -------------------------------------------------------------------------- */
/* Scopes — format aware                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Participation is a write on the player's own account, so joining needs
 * `tournament:write` — and nothing else.
 */
export const LICHESS_PLAY_SCOPES = ["tournament:write"] as const;
export const LICHESS_PLAY_SCOPE_PARAM = LICHESS_PLAY_SCOPES.join(" ");

/**
 * Swiss, and only Swiss, also needs team membership (Lichess restricts Swiss
 * play to members of the hosting team). When a Swiss player still has to join
 * the team, both grants are asked for in one consent instead of two round
 * trips. An Arena player is never asked for team permission.
 */
export const LICHESS_PLAY_WITH_TEAM_SCOPES = ["team:write", "tournament:write"] as const;
export const LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM = LICHESS_PLAY_WITH_TEAM_SCOPES.join(" ");

export type LobbyFormat = "arena" | "swiss";

/**
 * The scope string to request for a player who wants to take part.
 *
 * `needsTeamGrant` is decided server-side from the real eligibility state; it
 * can only ever be true for Swiss.
 */
export function playScopeParam(
  format: LobbyFormat,
  options?: { needsTeamGrant?: boolean },
): string {
  if (format === "swiss" && options?.needsTeamGrant === true) {
    return LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM;
  }
  return LICHESS_PLAY_SCOPE_PARAM;
}

/** True when the stored grant may join/withdraw on the player's behalf. */
export function hasPlayScope(raw: string | null | undefined): boolean {
  return parseScopes(raw).includes("tournament:write");
}

/* -------------------------------------------------------------------------- */
/* Participation record                                                        */
/* -------------------------------------------------------------------------- */

export const PARTICIPANT_STATES = [
  /** Nothing recorded, or the player never joined. */
  "not_joined",
  /** We asked Lichess to join and could not confirm it yet. */
  "join_pending",
  /** Confirmed by Lichess. */
  "joined",
  /** The player withdrew through ChessManager. */
  "withdrawn",
  /** Lichess refused; the reason code says why. */
  "join_failed",
] as const;
export type ParticipantState = (typeof PARTICIPANT_STATES)[number];

export function isParticipantState(value: unknown): value is ParticipantState {
  return PARTICIPANT_STATES.includes(value as ParticipantState);
}

export const JOIN_FAILURE_REASONS = [
  "not_authorized",
  "tournament_closed",
  "not_eligible",
  "rate_limited",
  "provider_unavailable",
  "unknown",
] as const;
export type JoinFailureReason = (typeof JOIN_FAILURE_REASONS)[number];

/** Maps a provider HTTP status to a stored reason code. */
export function joinFailureReason(status: number): JoinFailureReason {
  if (status === 401) return "not_authorized";
  if (status === 403) return "not_eligible";
  if (status === 404 || status === 400) return "tournament_closed";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_unavailable";
  return "unknown";
}

/**
 * Lichess' own wording for "this token may not do that".
 *
 * lila answers a *valid* token that lacks `tournament:write` with HTTP 403 and
 * a "Missing scope" body, while an unknown/absent token is a 401. Without the
 * body, 403 reads as "the tournament refused this player" (an eligibility
 * problem the player cannot fix) when the real remedy is re-authorizing the
 * account — which is exactly the misdiagnosis this investigation found.
 */
const MISSING_SCOPE_PATTERN = /missing\s+scope|insufficient\s+scope|tournament:write/i;

/** Lichess reports an existing registration as a plain, successful no-op. */
const ALREADY_JOINED_PATTERN = /already\s+(in|joined|playing|registered)/i;

export function isMissingScopeError(error: string | null | undefined): boolean {
  return typeof error === "string" && MISSING_SCOPE_PATTERN.test(error);
}

export function isAlreadyJoinedError(error: string | null | undefined): boolean {
  return typeof error === "string" && ALREADY_JOINED_PATTERN.test(error);
}

/**
 * Keeps a provider error usable for diagnosis and safe to store: one short,
 * single-line string with anything credential-shaped removed.
 */
export function sanitizeProviderError(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const flattened = raw.replace(/\s+/g, " ").trim();
  if (!flattened) return null;
  const redacted = flattened
    .replace(/\blip_[A-Za-z0-9]+/g, "[redacted]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/"?(access_?token|authorization|token)"?\s*[:=]\s*"?[^",\s]+/gi, "$1=[redacted]");
  return redacted.slice(0, 300);
}

/**
 * Status + sanitized body together decide the reason. The body is only ever
 * used to *narrow* a status, never to widen a grant.
 */
export function joinFailureFrom(
  status: number,
  error: string | null | undefined,
): JoinFailureReason {
  if (isMissingScopeError(error)) return "not_authorized";
  if (status === 400 && typeof error === "string" && /full|closed|finish|over/i.test(error)) {
    return "tournament_closed";
  }
  return joinFailureReason(status);
}

/** Player-facing wording for a reason code. Never provider text. */
export function describeJoinFailure(reason: JoinFailureReason | null): string {
  switch (reason) {
    case "not_authorized":
      return "Lichess didn't accept the permission for your account. Authorize again to continue.";
    case "not_eligible":
      return "Lichess didn't let your account into this tournament. Check your eligibility and try again.";
    case "tournament_closed":
      return "This tournament isn't accepting players right now.";
    case "rate_limited":
      return "Lichess is busy right now. Try again in a minute.";
    case "provider_unavailable":
      return "Lichess is temporarily unavailable. Nothing was changed — try again shortly.";
    default:
      return "We couldn't complete this on Lichess. Try again.";
  }
}

/* -------------------------------------------------------------------------- */
/* External tournament status                                                  */
/* -------------------------------------------------------------------------- */

export const EXTERNAL_TOURNAMENT_PHASES = ["created", "started", "finished", "unknown"] as const;
export type ExternalTournamentPhase = (typeof EXTERNAL_TOURNAMENT_PHASES)[number];

export interface ExternalTournamentStatus {
  externalId: string;
  format: LobbyFormat;
  name: string | null;
  phase: ExternalTournamentPhase;
  /** Players currently in the external tournament, as reported by Lichess. */
  players: number | null;
  startsAt: string | null;
  /** "3+2" style summary, when Lichess reports a clock. */
  timeControl: string | null;
  /** Swiss only. */
  rounds: number | null;
  /** Arena only, in minutes. */
  durationMinutes: number | null;
  url: string;
}

/** Joining is only meaningful before the event has finished. */
export function acceptsJoins(phase: ExternalTournamentPhase): boolean {
  return phase === "created" || phase === "started" || phase === "unknown";
}

/**
 * A "not in the list" answer is only trustworthy once the event has started:
 * before the start, Lichess' results/standings are empty even for players who
 * have joined. Treating that as "not joined" would silently undo a real join.
 */
export function absenceIsConclusive(phase: ExternalTournamentPhase): boolean {
  return phase === "started" || phase === "finished";
}

/* -------------------------------------------------------------------------- */
/* Endpoints                                                                   */
/* -------------------------------------------------------------------------- */

export interface LobbyEndpoints {
  status: string;
  join: string;
  withdraw: string;
  results: string;
}

/** The official paths for one external tournament, by format. */
export function lichessLobbyPaths(format: LobbyFormat, externalId: string): LobbyEndpoints {
  const id = encodeURIComponent(externalId);
  const base = format === "swiss" ? `/api/swiss/${id}` : `/api/tournament/${id}`;
  return {
    status: base,
    join: `${base}/join`,
    withdraw: `${base}/withdraw`,
    results: `${base}/results`,
  };
}

/* -------------------------------------------------------------------------- */
/* Lobby state machine                                                         */
/* -------------------------------------------------------------------------- */

export const LOBBY_STATES = [
  /** The tournament has no external tournament yet. */
  "not_ready",
  /** No Lichess account connected. */
  "lichess_required",
  /** Connected, but not eligible yet (Swiss team membership). */
  "eligibility_required",
  /** Eligible, but ChessManager may not act on Lichess for this player yet. */
  "permission_required",
  /** Everything is in place — the player may join. */
  "ready_to_join",
  /** Asked, not confirmed yet. */
  "join_pending",
  /** Confirmed by Lichess. */
  "joined",
  /** The player withdrew. */
  "withdrawn",
  /** Lichess refused the last attempt. */
  "join_failed",
  /** The external tournament is over. */
  "tournament_closed",
] as const;
export type LobbyState = (typeof LOBBY_STATES)[number];

export type LobbyAction = "none" | "connect" | "eligibility" | "authorize" | "join" | "withdraw";

export interface LobbyInput {
  /** Is an external tournament linked to this ChessManager tournament? */
  externalLinked: boolean;
  format: LobbyFormat;
  phase: ExternalTournamentPhase;
  /** Phase 1 identity. */
  connected: boolean;
  /** Phase 4 outcome: may this player play this format at all? */
  eligible: boolean;
  /** Does the stored grant carry `tournament:write`? */
  playAuthorized: boolean;
  participant: ParticipantState;
}

export interface LobbyResult {
  state: LobbyState;
  action: LobbyAction;
}

/**
 * The single answer to "what can this player do in this lobby right now?".
 *
 * SEQUENCING FIX (Phase 5). The first version answered `not_ready` as soon as
 * no external tournament was linked, which hid the permission step behind the
 * organizer's provisioning: the player could not grant `tournament:write`
 * until an Arena existed. Granting participation permission is an
 * authorization on the player's OWN Lichess account and needs no external
 * tournament id, so the account → eligibility → permission chain resolves
 * first and only the join step waits for the organizer.
 *
 * Double clicks, refreshes and second tabs all resolve through this function
 * plus the reconciled participation record, so a confirmed join never offers
 * "Join" again.
 */
export function resolveLobbyState(input: LobbyInput): LobbyResult {
  if (input.externalLinked && input.participant === "joined") {
    return input.phase === "finished"
      ? { state: "joined", action: "none" }
      : { state: "joined", action: "withdraw" };
  }
  if (input.externalLinked && input.phase === "finished") {
    return { state: "tournament_closed", action: "none" };
  }
  // Account-level steps: all three are reachable before the organizer opens
  // the external tournament.
  if (!input.connected) return { state: "lichess_required", action: "connect" };
  if (!input.eligible) return { state: "eligibility_required", action: "eligibility" };
  if (!input.playAuthorized) return { state: "permission_required", action: "authorize" };
  // Everything the player controls is done; joining needs the organizer.
  if (!input.externalLinked) return { state: "not_ready", action: "none" };
  if (input.participant === "join_pending") return { state: "join_pending", action: "join" };
  if (input.participant === "join_failed") return { state: "join_failed", action: "join" };
  if (input.participant === "withdrawn") return { state: "withdrawn", action: "join" };
  return { state: "ready_to_join", action: "join" };
}

/* -------------------------------------------------------------------------- */
/* Copy                                                                        */
/* -------------------------------------------------------------------------- */

export const LOBBY_LABELS: Record<LobbyState, string> = {
  not_ready: "Not ready yet",
  lichess_required: "Lichess account needed",
  eligibility_required: "Eligibility needed",
  permission_required: "Permission needed",
  ready_to_join: "Not joined",
  join_pending: "Waiting for Lichess",
  joined: "✓ Joined",
  withdrawn: "Withdrawn",
  join_failed: "Couldn't join",
  tournament_closed: "Tournament finished",
};

export const LOBBY_DESCRIPTIONS: Record<LobbyState, string> = {
  not_ready:
    "Waiting for the organizer to open the online tournament. Everything on your side is done.",
  lichess_required: "Connect your Lichess account to play this online tournament.",
  eligibility_required: "Your Lichess account isn't eligible for this tournament yet.",
  permission_required: "Allow ChessManager to join tournaments on your Lichess account.",

  ready_to_join: "You're ready. Join the tournament to take your place.",
  join_pending: "We've asked Lichess to add you. Refresh in a moment to confirm.",
  joined: "You're ready for the tournament.",
  withdrawn: "You're no longer in this tournament. You can join again while it's open.",
  join_failed: "The last attempt didn't go through. You can try again.",
  tournament_closed: "This tournament has finished.",
};

export const LOBBY_ACTION_LABELS: Record<Exclude<LobbyAction, "none">, string> = {
  connect: "Connect Lichess",
  eligibility: "Check my eligibility",
  authorize: "Allow ChessManager",
  join: "Join tournament",
  withdraw: "Withdraw",
};

/**
 * The permission section is its own step in the lobby, available as soon as
 * the player is eligible — it never waits for the external tournament.
 */
export const PERMISSION_SECTION = {
  label: "Permission to join",
  hint: "Allow ChessManager to join tournaments on your Lichess account",
  action: "Authorize",
  allowed: "✓ Allowed",
  missing: "Not allowed yet",
} as const;

/** What the Tournament row says while the organizer hasn't opened it. */
export const TOURNAMENT_SECTION_WAITING =
  "Waiting for the organizer to open the online tournament.";

export const LOBBY_MESSAGES = {
  joined: "You're in. Good luck!",
  alreadyJoined: "You're already in this tournament.",
  withdrawn: "You've been withdrawn from this tournament.",
  notReady: "This online tournament isn't open yet.",
  notConnected: "Connect your Lichess account first.",
  notEligible: "Your Lichess account isn't eligible for this tournament yet.",
  notAuthorized:
    "Allow ChessManager to join this tournament on your Lichess account, then try again.",
  closed: "This tournament isn't accepting players right now.",
  pending: "Lichess hasn't confirmed yet. Refresh in a moment.",
  failed: "We couldn't complete this on Lichess. Try again.",
} as const;

export const PHASE_LABELS: Record<ExternalTournamentPhase, string> = {
  created: "Not started",
  started: "In progress",
  finished: "Finished",
  unknown: "Status unavailable",
};

/* -------------------------------------------------------------------------- */
/* Organizer readiness                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Honest counting rule.
 *
 * Registered players are roster entries; they are not linked to ChessManager
 * login accounts in the current data model. Lobby figures can therefore only
 * describe the players who opened the online lobby while signed in, and are
 * labelled as such. They are never presented as whole-roster readiness.
 */
export const READINESS_LOBBY_NOTE =
  "Lobby figures count players who opened the online lobby while signed in. Registered players aren't linked to login accounts, so these are not whole-roster totals.";

export interface ReadinessCounts {
  /** Full tournament registration count (roster entries). */
  registered: number;
  /** Lobby participants with a connected Lichess account. */
  lichessLinked: number;
  /** Lobby participants who are eligible for this format. */
  eligible: number;
  /** Lobby participants confirmed as joined on Lichess. */
  joined: number;
}

export const READINESS_LABELS = {
  registered: "Registered players",
  lichessLinked: "Lichess linked",
  eligible: "Eligible",
  joined: "Joined on Lichess",
  registrationGroup: "Tournament registration",
  lobbyGroup: "Online participants (lobby)",
} as const;

/* -------------------------------------------------------------------------- */
/* Arena pre-start participation scope (Phase 6 correction)                     */
/* -------------------------------------------------------------------------- */

/**
 * ROOT CAUSE OF THE PRE-START DISCREPANCY.
 *
 * `online_tournament_participants` holds one row per (tournament, player) and
 * records the external tournament it was established against. When an organizer
 * re-provisions an online tournament, the previous external tournament is
 * detached and a NEW Lichess Arena id is linked — but the participation row
 * survives with the OLD external id. The lobby read `state = 'joined'` without
 * comparing ids, so ChessManager showed "Joined" for an Arena the player had
 * never joined, while Lichess correctly reported 0 players.
 *
 * Reconciliation could not repair it either: before an Arena starts, Lichess'
 * `/results` stream is legitimately empty, so the read is inconclusive
 * (`absenceIsConclusive` is false) and the stale row was preserved.
 *
 * Participation is therefore only meaningful for the external tournament it was
 * established against.
 */
export function participationMatchesExternal(
  recordExternalId: string | null | undefined,
  currentExternalId: string | null | undefined,
): boolean {
  if (!currentExternalId) return false;
  if (!recordExternalId) return false;
  return recordExternalId === currentExternalId;
}

/**
 * The participant state that may be acted on for the currently linked external
 * tournament. A record from a different (detached) external tournament is
 * history, never participation.
 */
export function effectiveParticipantState(
  state: ParticipantState,
  recordExternalId: string | null | undefined,
  currentExternalId: string | null | undefined,
): ParticipantState {
  return participationMatchesExternal(recordExternalId, currentExternalId) ? state : "not_joined";
}

/**
 * Pre-start corroboration of a join.
 *
 * Before an Arena starts there is no documented per-player read: `/results`
 * is empty and standings do not exist yet. `GET /api/tournament/{id}` does
 * report `nbPlayers`, and Lichess counts a player as soon as they are
 * registered — so a tournament still reporting zero players immediately after
 * our own successful join proves the join did not register.
 *
 * `null` means "no corroboration available"; it is never read as a negative.
 */
export function joinRegistered(playersAfterJoin: number | null | undefined): boolean | null {
  if (typeof playersAfterJoin !== "number" || !Number.isFinite(playersAfterJoin)) return null;
  return playersAfterJoin > 0;
}

/* -------------------------------------------------------------------------- */
/* Waiting semantics                                                           */
/* -------------------------------------------------------------------------- */

export const WAITING_STAGES = [
  "not_started",
  "waiting_opponent",
  "game_found",
  "waiting_next",
  "finished",
] as const;
export type WaitingStage = (typeof WAITING_STAGES)[number];

/**
 * What a joined player is actually waiting for. `hasGame` is the server's own
 * discovery of a game for THIS player — the browser never supplies a game id,
 * so "game found" can never be shown before a real game exists.
 */
/**
 * Phase 9D: explicit player lifecycle. `gamesPlayed` (from the synced result
 * cache) only distinguishes "waiting for pairing" from "waiting for next game".
 */
export function waitingStage(
  phase: ExternalTournamentPhase,
  hasGame: boolean,
  gamesPlayed = 0,
): WaitingStage {
  if (phase === "finished") return "finished";
  if (hasGame) return "game_found";
  if (phase === "created") return "not_started";
  return gamesPlayed > 0 ? "waiting_next" : "waiting_opponent";
}

export const WAITING_LABELS: Record<WaitingStage, string> = {
  not_started: "Joined — tournament not started",
  waiting_opponent: "Joined — waiting for opponent",
  game_found: "Game starting",
  waiting_next: "Waiting for your next game",
  finished: "Tournament finished",
};

export const WAITING_DESCRIPTIONS: Record<WaitingStage, string> = {
  not_started: "You're registered for the tournament. Waiting for it to start.",
  waiting_opponent: "You're in the Arena and waiting for your next opponent.",
  game_found: "Your game is ready.",
  waiting_next:
    "Your last game is over. Lichess is pairing you with your next opponent — stay on this page.",
  finished: "The tournament has finished on Lichess. Your final result is shown below.",
};

/** Copy for the game screen once play has actually begun. */
export const GAME_IN_PROGRESS_LABEL = "Game in progress";
export const GAME_IN_PROGRESS_DESCRIPTION = "Your game is in progress.";

/* -------------------------------------------------------------------------- */
/* Phase 9C — organizer participant lifecycle                                  */
/* -------------------------------------------------------------------------- */

/** One coherent pipeline per player, furthest stage reached. */
export const PARTICIPANT_STAGES = [
  "registered",
  "connected",
  "eligible",
  "joined",
  "playing",
  "completed",
] as const;
export type ParticipantStage = (typeof PARTICIPANT_STAGES)[number];

export const PARTICIPANT_STAGE_LABELS: Record<ParticipantStage, string> = {
  registered: "Registered",
  connected: "Lichess connected",
  eligible: "Eligible",
  joined: "Joined",
  playing: "Playing",
  completed: "Completed",
};

export interface StageInput {
  hasAccount: boolean;
  lichessConnected: boolean;
  eligible: boolean;
  joined: boolean;
  /** An unfinished game seen by the last result sync. */
  playing: boolean;
  gamesCompleted: number;
  tournamentFinished: boolean;
}

/** Pure: the furthest stage a player has reached. Never optimistic. */
export function participantStage(i: StageInput): ParticipantStage {
  if (!i.hasAccount || !i.lichessConnected) return "registered";
  if (!i.eligible) return "connected";
  if (!i.joined && i.gamesCompleted === 0) return "eligible";
  if (i.playing) return "playing";
  if (i.tournamentFinished && (i.joined || i.gamesCompleted > 0)) return "completed";
  return "joined";
}
