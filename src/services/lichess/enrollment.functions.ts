// Online Tournaments, Phase 4 — player enrollment / eligibility server functions.
//
// Authorization: every function is `requireSupabaseAuth` and acts ONLY on the
// caller's own account (`context.userId`). There is no organizer-side path
// that enrolls someone else — Lichess does not allow it and neither does this
// code. Tokens are decrypted inside `*.server.ts` modules loaded dynamically
// inside handlers, and never appear in a response.

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import {
  ELIGIBILITY_ACTION_LABELS,
  ELIGIBILITY_DESCRIPTIONS,
  ELIGIBILITY_LABELS,
  ENROLLMENT_MESSAGES,
  describeTeamJoinFailure,
  hasTeamMemberScope,
  isTeamMembershipStatus,
  resolveEligibility,
  type EligibilityAction,
  type EligibilityState,
  type LichessTeamMembershipStatus,
  type TeamJoinFailureReason,
} from "@/lib/lichess/enrollment";

/** Membership is re-read from Lichess at most this often on a page load. */
const RECONCILE_AFTER_MS = 60_000;

/** Safe projection for the player UI. No tokens, no provider payloads. */
export interface OnlineEligibilityView {
  /** Phase 1 identity. */
  connected: boolean;
  lichessUsername: string | null;
  /** Swiss prerequisite configuration on this deployment. */
  teamConfigured: boolean;
  membershipStatus: LichessTeamMembershipStatus | null;
  lastVerifiedAt: string | null;
  /** State machine output. */
  state: EligibilityState;
  action: EligibilityAction;
  label: string;
  description: string;
  actionLabel: string | null;
}

interface AccountRow {
  connected: boolean;
  username: string | null;
  teamAuthorized: boolean;
}

async function loadAccount(supabase: SupabaseClient, userId: string): Promise<AccountRow> {
  const { data } = await supabase
    .from("player_lichess_accounts")
    .select("lichess_username, connection_status, scopes")
    .eq("profile_id", userId)
    .maybeSingle();
  return {
    connected: data?.connection_status === "connected",
    username: (data?.lichess_username as string | null) ?? null,
    teamAuthorized: hasTeamMemberScope(data?.scopes as string | null),
  };
}

async function loadMembership(
  supabase: SupabaseClient,
  userId: string,
  teamId: string,
): Promise<{
  status: LichessTeamMembershipStatus | null;
  lastVerifiedAt: string | null;
}> {
  const { data } = await supabase
    .from("lichess_team_memberships")
    .select("status, last_verified_at")
    .eq("profile_id", userId)
    .eq("team_id", teamId)
    .maybeSingle();
  const status = isTeamMembershipStatus(data?.status) ? data.status : null;
  return { status, lastVerifiedAt: (data?.last_verified_at as string | null) ?? null };
}

function viewOf(input: {
  account: AccountRow;
  teamId: string | null;
  membership: LichessTeamMembershipStatus | null;
  lastVerifiedAt: string | null;
  format: "arena" | "swiss";
}): OnlineEligibilityView {
  const { state, action } = resolveEligibility({
    format: input.format,
    connected: input.account.connected,
    teamConfigured: Boolean(input.teamId),
    membership: input.membership,
    teamAuthorized: input.account.teamAuthorized,
  });
  return {
    connected: input.account.connected,
    lichessUsername: input.account.username,
    teamConfigured: Boolean(input.teamId),
    membershipStatus: input.membership,
    lastVerifiedAt: input.lastVerifiedAt,
    state,
    action,
    label: ELIGIBILITY_LABELS[state],
    description: ELIGIBILITY_DESCRIPTIONS[state],
    actionLabel: action === "none" ? null : ELIGIBILITY_ACTION_LABELS[action],
  };
}

/* -------------------------------------------------------------------------- */
/* Read                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The caller's own online-tournament eligibility.
 *
 * Arena asks for nothing beyond a connected account, because Lichess imposes
 * no team rule on Arena. Swiss reflects the real Lichess rule, reconciled
 * against the official public membership list rather than trusted locally.
 */
export const getMyOnlineEligibility = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input?: { format?: "arena" | "swiss" }) => ({
    format: input?.format === "arena" ? ("arena" as const) : ("swiss" as const),
  }))
  .handler(async ({ data, context }): Promise<OnlineEligibilityView> => {
    const account = await loadAccount(context.supabase, context.userId);

    const { chessManagerTeamId } = await import("@/services/lichess/lichessTeam.server");
    const teamId = chessManagerTeamId();

    if (data.format === "arena" || !teamId || !account.connected) {
      return viewOf({
        account,
        teamId,
        membership: null,
        lastVerifiedAt: null,
        format: data.format,
      });
    }

    let { status, lastVerifiedAt } = await loadMembership(context.supabase, context.userId, teamId);

    // Reconciliation: Lichess is authoritative. A stale or pending record is
    // re-read from the public membership list (no token, no scope needed).
    const stale =
      !lastVerifiedAt || Date.now() - new Date(lastVerifiedAt).getTime() > RECONCILE_AFTER_MS;
    if (account.username && stale && status !== "failed") {
      const { isTeamMemberOnLichess, saveTeamMembership } =
        await import("@/services/lichess/lichessTeam.server");
      const memberOnLichess = await isTeamMemberOnLichess(account.username, teamId);
      if (memberOnLichess !== null) {
        const isMember = memberOnLichess;
        const next: LichessTeamMembershipStatus | null = isMember
          ? "member"
          : status === "pending"
            ? "pending"
            : status === "member"
              ? "left"
              : null;
        if (next) {
          await saveTeamMembership({
            profileId: context.userId,
            teamId,
            status: next,
            verified: true,
          });
          status = next;
          lastVerifiedAt = new Date().toISOString();
        }
      }
    }

    return viewOf({ account, teamId, membership: status, lastVerifiedAt, format: data.format });
  });

/* -------------------------------------------------------------------------- */
/* Enroll                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Asks Lichess to add the CALLER's own account to the ChessManager team.
 *
 * Uses the player's own token and their own `team:write` grant. A refusal is
 * recorded as a failure with a reason code and surfaced as "authorize again" —
 * there is no automatic retry, and no membership row is ever written on the
 * strength of a hopeful provider response: the result is read back from the
 * official membership list before anything is called eligible.
 */
export const requestTeamEligibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({ context }): Promise<{ status: LichessTeamMembershipStatus; message: string }> => {
      const account = await loadAccount(context.supabase, context.userId);
      if (!account.connected || !account.username) {
        throw serverError(ENROLLMENT_MESSAGES.notConnected, 400);
      }
      if (!account.teamAuthorized) throw serverError(ENROLLMENT_MESSAGES.notAuthorized, 403);

      const {
        chessManagerTeamId,
        isTeamMemberOnLichess,
        fetchTeamSummary,
        joinTeamAsUser,
        saveTeamMembership,
        TEAM_JOIN_MESSAGE,
      } = await import("@/services/lichess/lichessTeam.server");

      const teamId = chessManagerTeamId();
      if (!teamId) throw serverError(ENROLLMENT_MESSAGES.unavailable, 503);

      // Already a member? Record it and stop — repeated clicks are inert.
      const before = await isTeamMemberOnLichess(account.username, teamId);
      if (before === true) {
        await saveTeamMembership({
          profileId: context.userId,
          teamId,
          status: "member",
          verified: true,
        });
        return { status: "member", message: ENROLLMENT_MESSAGES.joined };
      }

      const { decryptStoredToken } = await import("@/services/lichess/lichess.server");
      const token = await decryptStoredToken(context.userId);
      if (!token) throw serverError(ENROLLMENT_MESSAGES.notAuthorized, 403);

      const summary = await fetchTeamSummary(teamId);
      const result = await joinTeamAsUser({
        accessToken: token,
        teamId,
        // A message is only accepted (and required) by teams that screen joins.
        ...(summary && !summary.open ? { message: TEAM_JOIN_MESSAGE } : {}),
      });

      if (!result.accepted) {
        const reason: TeamJoinFailureReason = result.reason;
        await saveTeamMembership({
          profileId: context.userId,
          teamId,
          status: "failed",
          failureReason: reason,
        });
        if (reason === "not_authorized") {
          // The stored grant is not usable: put the player back on "authorize".
          const { markNeedsReauthorization } = await import("@/services/lichess/lichess.server");
          await markNeedsReauthorization(context.userId);
        }
        throw serverError(describeTeamJoinFailure(reason), 502);
      }

      // Read membership back instead of trusting the join response.
      const after = await isTeamMemberOnLichess(account.username, teamId);
      const isMember = after === true;
      const status: LichessTeamMembershipStatus = isMember ? "member" : "pending";
      await saveTeamMembership({
        profileId: context.userId,
        teamId,
        status,
        verified: isMember,
      });
      return {
        status,
        message: isMember ? ENROLLMENT_MESSAGES.joined : ENROLLMENT_MESSAGES.requested,
      };
    },
  );
