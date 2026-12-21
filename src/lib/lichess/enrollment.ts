// Online Tournaments, Phase 4 — pure Swiss-team / enrollment rules.
//
// Browser-safe on purpose (the player card imports the copy), holds no
// credentials, performs no I/O and never touches a token.
//
// Official references checked while writing this module (OpenAPI spec of
// https://lichess-org.github.io/api/ , file doc/specs/lichess-api.yaml):
//   Swiss is team-only .................. https://lichess.org/swiss
//   POST /api/swiss/new/{teamId} ........ scope: tournament:write, caller must
//                                         be a leader of {teamId}
//   POST /team/{teamId}/join ............ scope: team:write, acts on the
//                                         AUTHENTICATED user only
//   POST /team/{teamId}/quit ............ scope: team:write
//   GET  /api/team/of/{username} ........ no scope; public membership read
//   GET  /api/team/{teamId} ............. no scope; `open`, `nbMembers`
//   GET  /api/team/{teamId}/users ....... scope: team:read, streams <= 5,000
//   POST /api/team/{teamId}/request/{userId}/accept ... scope: team:lead
//   POST /api/team/{teamId}/kick/{userId} ............. scope: team:lead
//
// The decisive finding: there is NO endpoint that creates a team, and NO
// endpoint that lets a leader add an arbitrary player. A leader may only
// accept a join request the player themselves made, or kick. Membership is
// therefore always the player's own authorized action.

import { parseScopes } from "@/lib/lichess/provisioning";

/* -------------------------------------------------------------------------- */
/* Scopes                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The only scope a PLAYER is ever asked for in Phase 4, and only when Swiss
 * eligibility is actually needed. It authorizes joining/leaving teams with the
 * player's own account — nothing about tournaments, games or their profile.
 */
export const LICHESS_TEAM_MEMBER_SCOPES = ["team:write"] as const;
export const LICHESS_TEAM_MEMBER_SCOPE_PARAM = LICHESS_TEAM_MEMBER_SCOPES.join(" ");

/** True when the stored grant may join a team on the player's behalf. */
export function hasTeamMemberScope(raw: string | null | undefined): boolean {
  return parseScopes(raw).includes("team:write");
}

/* -------------------------------------------------------------------------- */
/* Membership record                                                           */
/* -------------------------------------------------------------------------- */

export const TEAM_MEMBERSHIP_STATUSES = ["pending", "member", "failed", "left"] as const;
export type LichessTeamMembershipStatus = (typeof TEAM_MEMBERSHIP_STATUSES)[number];

export function isTeamMembershipStatus(value: unknown): value is LichessTeamMembershipStatus {
  return TEAM_MEMBERSHIP_STATUSES.includes(value as LichessTeamMembershipStatus);
}

/** Short, non-sensitive reason codes. Provider payloads are never stored. */
export const TEAM_JOIN_FAILURE_REASONS = [
  "not_authorized", // token lacks team:write, or Lichess refused it
  "team_closed", // team needs a password / is not joinable by us
  "rate_limited",
  "provider_unavailable",
  "unknown",
] as const;
export type TeamJoinFailureReason = (typeof TEAM_JOIN_FAILURE_REASONS)[number];

/** Maps a provider HTTP status to a stored reason code. */
export function teamJoinFailureReason(status: number): TeamJoinFailureReason {
  if (status === 401) return "not_authorized";
  if (status === 403) return "team_closed";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_unavailable";
  return "unknown";
}

/** Player-facing wording for a stored reason code. Never provider text. */
export function describeTeamJoinFailure(reason: TeamJoinFailureReason | null): string {
  switch (reason) {
    case "not_authorized":
      return "Lichess didn't accept the permission for your account. Authorize again to continue.";
    case "team_closed":
      return "The Lichess team isn't accepting this request automatically. Your organizer needs to approve you.";
    case "rate_limited":
      return "Lichess is busy right now. Try again in a minute.";
    case "provider_unavailable":
      return "Lichess is temporarily unavailable. Nothing was changed — try again shortly.";
    default:
      return "We couldn't complete this on Lichess. Try again.";
  }
}

/* -------------------------------------------------------------------------- */
/* Eligibility state machine                                                   */
/* -------------------------------------------------------------------------- */

export const ELIGIBILITY_STATES = [
  /** Nothing to do: this tournament imposes no Lichess prerequisite. */
  "not_required",
  /** The player has no connected Lichess account yet. */
  "connection_required",
  /** Connected, but the team permission has not been granted. */
  "authorization_required",
  /** Join request made; the team has to admit the player. */
  "enrollment_pending",
  /** Verified: the player can play this tournament. */
  "eligible",
  /** Lichess refused; reauthorization or organizer action is needed. */
  "enrollment_failed",
  /** Swiss has no configured ChessManager team on this deployment. */
  "unavailable",
] as const;
export type EligibilityState = (typeof ELIGIBILITY_STATES)[number];

/** What the player can do next, if anything. Drives the single button. */
export type EligibilityAction = "none" | "connect" | "authorize" | "join";

export interface EligibilityInput {
  /** The external format this tournament will use. */
  format: "arena" | "swiss" | "unspecified";
  /** Phase 1 identity: is a Lichess account connected to this profile? */
  connected: boolean;
  /** Does the deployment have a ChessManager Lichess team configured? */
  teamConfigured: boolean;
  /** Stored membership record for that team, if any. */
  membership: LichessTeamMembershipStatus | null;
  /** Has the player granted `team:write` for their own account? */
  teamAuthorized: boolean;
}

export interface EligibilityResult {
  state: EligibilityState;
  action: EligibilityAction;
}

/**
 * The single source of truth for "can this player play this online tournament".
 *
 * Arena deliberately has NO team requirement: Lichess imposes none, so
 * inventing one would be a fake prerequisite. Swiss follows the real Lichess
 * rule — team members only.
 */
export function resolveEligibility(input: EligibilityInput): EligibilityResult {
  if (input.format === "arena" || input.format === "unspecified") {
    return input.connected
      ? { state: "eligible", action: "none" }
      : { state: "connection_required", action: "connect" };
  }

  // Swiss.
  if (!input.connected) return { state: "connection_required", action: "connect" };
  if (!input.teamConfigured) return { state: "unavailable", action: "none" };

  switch (input.membership) {
    case "member":
      return { state: "eligible", action: "none" };
    case "pending":
      return { state: "enrollment_pending", action: "none" };
    case "failed":
      return { state: "enrollment_failed", action: "authorize" };
    default:
      // No record, or the player left the team again.
      return input.teamAuthorized
        ? { state: "enrollment_pending", action: "join" }
        : { state: "authorization_required", action: "authorize" };
  }
}

/* -------------------------------------------------------------------------- */
/* Membership reading                                                          */
/* -------------------------------------------------------------------------- */

/** True when the official `GET /api/team/of/{username}` list contains the team. */
export function containsTeam(teamIds: readonly string[], teamId: string): boolean {
  const wanted = teamId.trim().toLowerCase();
  return teamIds.some((id) => id.trim().toLowerCase() === wanted);
}

/**
 * Scale note, from the official spec: `GET /api/team/{teamId}/users` streams up
 * to 5,000 members. The Phase 4 target of 20–500 players fits a single
 * ChessManager team with a wide margin, so no academy-specific teams are
 * needed yet.
 */
export const LICHESS_TEAM_MEMBER_STREAM_LIMIT = 5000;

/* -------------------------------------------------------------------------- */
/* Copy                                                                        */
/* -------------------------------------------------------------------------- */

export const ELIGIBILITY_LABELS: Record<EligibilityState, string> = {
  not_required: "Not required",
  connection_required: "Not connected",
  authorization_required: "Action needed",
  enrollment_pending: "Waiting for approval",
  eligible: "Ready",
  enrollment_failed: "Action needed",
  unavailable: "Not available yet",
};

export const ELIGIBILITY_DESCRIPTIONS: Record<EligibilityState, string> = {
  not_required: "This tournament doesn't need anything from your Lichess account.",
  connection_required: "Connect your Lichess account to play this online tournament.",
  authorization_required:
    "Online tournament access isn't ready yet. Your Lichess account needs to be eligible for this Swiss tournament.",
  enrollment_pending: "Your request has been sent. You'll be ready once it's approved.",
  eligible: "You're ready to play this online tournament.",
  enrollment_failed:
    "Online tournament access isn't ready yet. Your Lichess account needs to be eligible for this Swiss tournament.",
  unavailable: "Swiss online tournaments aren't available yet.",
};

export const ELIGIBILITY_ACTION_LABELS: Record<Exclude<EligibilityAction, "none">, string> = {
  connect: "Connect Lichess",
  authorize: "Make my account eligible",
  join: "Make my account eligible",
};

export const ENROLLMENT_MESSAGES = {
  joined: "Your Lichess account is ready for this tournament.",
  requested: "Request sent. You'll be ready once it's approved.",
  notConnected: "Connect your Lichess account first.",
  notAuthorized: "Authorize ChessManager on Lichess first, then try again.",
  unavailable: "Swiss online tournaments aren't available yet.",
  failed: "We couldn't complete this on Lichess. Try again.",
} as const;
