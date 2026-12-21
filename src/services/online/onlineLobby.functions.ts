// Online Tournaments, Phase 5 — lobby server functions.
//
// Authorization: every function is `requireSupabaseAuth` and acts ONLY on the
// caller's own account (`context.userId`). The browser supplies a ChessManager
// tournament id and nothing else: provider, external tournament id, format and
// eligibility are all resolved server-side from the stored integration and the
// caller's own records. Tokens are decrypted inside `*.server.ts` modules
// loaded dynamically inside handlers, and never appear in a response.
//
// Phase 5 is not gameplay: there is no board, no move, no clock, no game
// stream and no polling loop here.

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import {
  hasTeamMemberScope,
  isTeamMembershipStatus,
  resolveEligibility,
  type EligibilityState,
  type LichessTeamMembershipStatus,
} from "@/lib/lichess/enrollment";
import {
  LOBBY_ACTION_LABELS,
  LOBBY_DESCRIPTIONS,
  LOBBY_LABELS,
  LOBBY_MESSAGES,
  READINESS_LOBBY_NOTE,
  acceptsJoins,
  describeJoinFailure,
  effectiveParticipantState,
  hasPlayScope,
  joinRegistered,
  isParticipantState,
  playScopeParam,
  resolveLobbyState,
  type ExternalTournamentStatus,
  type LobbyAction,
  type LobbyFormat,
  type LobbyState,
  type ParticipantState,
  type ReadinessCounts,
} from "@/lib/online/participation";
import { ONLINE_INTEGRATION_SELECT_COLS } from "@/services/online/online-tournaments.types";

/** Participation is re-read from Lichess at most this often on a page load. */
const RECONCILE_AFTER_MS = 60_000;

/* -------------------------------------------------------------------------- */
/* Shared resolution                                                           */
/* -------------------------------------------------------------------------- */

interface ResolvedTournament {
  id: string;
  name: string;
  online: boolean;
  externalId: string | null;
  format: LobbyFormat;
  provider: string;
}

async function resolveTournament(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<ResolvedTournament> {
  const { data: tournament } = await supabase
    .from("tournaments")
    .select("id, name, mode")
    .eq("id", tournamentId)
    .maybeSingle();
  if (!tournament) throw serverError("Tournament not found.", 404);

  const { data: integration } = await supabase
    .from("online_tournament_integrations")
    .select(ONLINE_INTEGRATION_SELECT_COLS)
    .eq("tournament_id", tournamentId)
    .neq("status", "detached")
    .maybeSingle();

  const row = (integration ?? null) as null | {
    provider: string;
    status: string;
    external_tournament_id: string | null;
    external_tournament_type: string;
  };

  return {
    id: tournament.id as string,
    name: tournament.name as string,
    online: tournament.mode === "online",
    externalId: row?.status === "linked" ? (row.external_tournament_id ?? null) : null,
    format: row?.external_tournament_type === "swiss" ? "swiss" : "arena",
    provider: row?.provider ?? "lichess",
  };
}

interface AccountRow {
  connected: boolean;
  username: string | null;
  teamAuthorized: boolean;
  playAuthorized: boolean;
}

async function loadAccount(supabase: SupabaseClient, userId: string): Promise<AccountRow> {
  const { data } = await supabase
    .from("player_lichess_accounts")
    .select("lichess_username, connection_status, scopes")
    .eq("profile_id", userId)
    .maybeSingle();
  const scopes = (data?.scopes as string | null) ?? null;
  return {
    connected: data?.connection_status === "connected",
    username: (data?.lichess_username as string | null) ?? null,
    teamAuthorized: hasTeamMemberScope(scopes),
    playAuthorized: hasPlayScope(scopes),
  };
}

/** Phase 4 eligibility, read (not re-derived) for this format. */
async function loadEligibility(
  supabase: SupabaseClient,
  userId: string,
  account: AccountRow,
  format: LobbyFormat,
): Promise<{ state: EligibilityState; eligible: boolean }> {
  const { chessManagerTeamId } = await import("@/services/lichess/lichessTeam.server");
  const teamId = format === "swiss" ? chessManagerTeamId() : null;

  let membership: LichessTeamMembershipStatus | null = null;
  if (teamId) {
    const { data } = await supabase
      .from("lichess_team_memberships")
      .select("status")
      .eq("profile_id", userId)
      .eq("team_id", teamId)
      .maybeSingle();
    membership = isTeamMembershipStatus(data?.status) ? data.status : null;
  }

  const { state } = resolveEligibility({
    format,
    connected: account.connected,
    teamConfigured: format === "swiss" ? Boolean(teamId) : true,
    membership,
    teamAuthorized: account.teamAuthorized,
  });
  return { state, eligible: state === "eligible" };
}

interface ParticipantRow {
  state: ParticipantState;
  lastVerifiedAt: string | null;
  /** The external tournament this record was established against. */
  externalTournamentId: string | null;
}

/**
 * Participation for the CURRENTLY linked external tournament.
 *
 * `currentExternalId` scopes the record: a row left behind by a detached Arena
 * is history and reads as `not_joined`, which is what stopped ChessManager from
 * showing "Joined" for an Arena the player had never joined.
 */
async function loadParticipant(
  supabase: SupabaseClient,
  tournamentId: string,
  userId: string,
  currentExternalId: string | null,
): Promise<ParticipantRow> {
  const { data } = await supabase
    .from("online_tournament_participants")
    .select("state, last_verified_at, external_tournament_id")
    .eq("tournament_id", tournamentId)
    .eq("profile_id", userId)
    .maybeSingle();
  const recordExternalId = (data?.external_tournament_id as string | null) ?? null;
  const stored: ParticipantState = isParticipantState(data?.state) ? data.state : "not_joined";
  const state = effectiveParticipantState(stored, recordExternalId, currentExternalId);
  const scoped = state === stored;
  return {
    state,
    lastVerifiedAt: scoped ? ((data?.last_verified_at as string | null) ?? null) : null,
    externalTournamentId: recordExternalId,
  };
}

/* -------------------------------------------------------------------------- */
/* Read                                                                        */
/* -------------------------------------------------------------------------- */

/** Safe projection for the lobby. No tokens, no provider payloads. */
export interface OnlineLobbyView {
  tournamentId: string;
  tournamentName: string;
  online: boolean;
  format: LobbyFormat;
  externalLinked: boolean;
  external: ExternalTournamentStatus | null;
  /** Player identity and eligibility, as Phases 1 and 4 established them. */
  connected: boolean;
  lichessUsername: string | null;
  eligibilityState: EligibilityState;
  eligible: boolean;
  playAuthorized: boolean;
  /** Participation. */
  participantState: ParticipantState;
  lastVerifiedAt: string | null;
  /** State machine output. */
  state: LobbyState;
  action: LobbyAction;
  label: string;
  description: string;
  actionLabel: string | null;
}

const tournamentInput = (input: { tournamentId: string }) => {
  if (!input || typeof input.tournamentId !== "string" || !input.tournamentId) {
    throw serverError("A tournament is required.", 400);
  }
  return { tournamentId: input.tournamentId };
};

/**
 * Everything the lobby needs, in one authenticated read.
 *
 * The external tournament is read from Lichess when it exists (one targeted
 * request per lobby load — no background polling), and a stale or pending
 * participation record is reconciled against Lichess. An unreachable provider
 * never overwrites a known state.
 */
export const getOnlineLobby = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ data, context }): Promise<OnlineLobbyView> => {
    const tournament = await resolveTournament(context.supabase, data.tournamentId);
    const account = await loadAccount(context.supabase, context.userId);
    const eligibility = await loadEligibility(
      context.supabase,
      context.userId,
      account,
      tournament.format,
    );
    let participant = await loadParticipant(
      context.supabase,
      data.tournamentId,
      context.userId,
      tournament.externalId,
    );

    let external: ExternalTournamentStatus | null = null;
    if (tournament.externalId) {
      const { providerFor } = await import("@/services/online/lichessOnlineProvider.server");
      const provider = providerFor(tournament.provider);
      const ref = { externalId: tournament.externalId, format: tournament.format };
      external = await provider.getStatus(ref);

      // Reconciliation: Lichess is authoritative. A stale "joined"/"pending"
      // record is re-read; "couldn't check" leaves the record untouched.
      const stale =
        !participant.lastVerifiedAt ||
        Date.now() - new Date(participant.lastVerifiedAt).getTime() > RECONCILE_AFTER_MS;
      const worthChecking = participant.state === "joined" || participant.state === "join_pending";
      if (external && account.username && stale && worthChecking) {
        const onLichess = await provider.getParticipantState(ref, account.username, external.phase);
        if (onLichess !== null) {
          const next: ParticipantState = onLichess ? "joined" : "not_joined";
          const { saveParticipation } = await import("@/services/online/participants.server");
          await saveParticipation({
            tournamentId: tournament.id,
            profileId: context.userId,
            externalTournamentId: tournament.externalId,
            format: tournament.format,
            state: next,
            verified: true,
          });
          participant = {
            state: next,
            lastVerifiedAt: new Date().toISOString(),
            externalTournamentId: tournament.externalId,
          };
        }
      }
    }

    const { state, action } = resolveLobbyState({
      externalLinked: Boolean(tournament.externalId),
      format: tournament.format,
      phase: external?.phase ?? "unknown",
      connected: account.connected,
      eligible: eligibility.eligible,
      playAuthorized: account.playAuthorized,
      participant: participant.state,
    });

    return {
      tournamentId: tournament.id,
      tournamentName: tournament.name,
      online: tournament.online,
      format: tournament.format,
      externalLinked: Boolean(tournament.externalId),
      external,
      connected: account.connected,
      lichessUsername: account.username,
      eligibilityState: eligibility.state,
      eligible: eligibility.eligible,
      playAuthorized: account.playAuthorized,
      participantState: participant.state,
      lastVerifiedAt: participant.lastVerifiedAt,
      state,
      action,
      label: LOBBY_LABELS[state],
      description: LOBBY_DESCRIPTIONS[state],
      actionLabel: action === "none" ? null : LOBBY_ACTION_LABELS[action],
    };
  });

/* -------------------------------------------------------------------------- */
/* Permission (format aware)                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Starts the Lichess authorization a PLAYER needs to take part.
 *
 * The requested scope is decided here, from the tournament's real format:
 *   Arena → `tournament:write` only — an Arena player is never asked for team
 *           permission;
 *   Swiss → `tournament:write`, plus `team:write` only when this player still
 *           has to join the ChessManager team for Swiss eligibility.
 * Organizer and identity grants are untouched.
 */
export const startOnlinePlayAuthorization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ data, context }): Promise<{ authorizeUrl: string }> => {
    const tournament = await resolveTournament(context.supabase, data.tournamentId);
    if (!tournament.online) throw serverError(LOBBY_MESSAGES.notReady, 400);

    const account = await loadAccount(context.supabase, context.userId);
    const eligibility = await loadEligibility(
      context.supabase,
      context.userId,
      account,
      tournament.format,
    );
    const needsTeamGrant = tournament.format === "swiss" && !eligibility.eligible;

    const { buildLichessAuthorizeUrl } = await import("@/lib/lichess/oauth");
    const {
      createOAuthState,
      createPkcePair,
      lichessClientId,
      lichessRedirectUri,
      purgeExpiredAuthorizations,
      savePendingAuthorization,
    } = await import("@/services/lichess/lichess.server");

    void purgeExpiredAuthorizations();

    const purpose = needsTeamGrant ? ("play_team" as const) : ("play" as const);
    const redirectUri = lichessRedirectUri();
    const state = createOAuthState(purpose);
    const { verifier, challenge } = await createPkcePair();

    await savePendingAuthorization({
      state,
      profileId: context.userId,
      codeVerifier: verifier,
      redirectUri,
    });

    return {
      authorizeUrl: buildLichessAuthorizeUrl({
        clientId: lichessClientId(),
        redirectUri,
        state,
        codeChallenge: challenge,
        scope: playScopeParam(tournament.format, { needsTeamGrant }),
      }),
    };
  });

/* -------------------------------------------------------------------------- */
/* Join / withdraw                                                             */
/* -------------------------------------------------------------------------- */

interface ActionResult {
  state: ParticipantState;
  message: string;
}

/**
 * Joins the caller's own account to the external tournament.
 *
 * Idempotent by construction: a record already confirmed as `joined` returns
 * immediately, and when Lichess says the player is in (whether that is new or
 * pre-existing) the record simply reconciles to `joined`. Double clicks, two
 * tabs and refreshes therefore cannot produce duplicate operations.
 */
export const joinOnlineTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const tournament = await resolveTournament(context.supabase, data.tournamentId);
    if (!tournament.online || !tournament.externalId) {
      throw serverError(LOBBY_MESSAGES.notReady, 409);
    }

    const account = await loadAccount(context.supabase, context.userId);
    if (!account.connected || !account.username) {
      throw serverError(LOBBY_MESSAGES.notConnected, 400);
    }

    const eligibility = await loadEligibility(
      context.supabase,
      context.userId,
      account,
      tournament.format,
    );
    if (!eligibility.eligible) throw serverError(LOBBY_MESSAGES.notEligible, 403);
    if (!account.playAuthorized) throw serverError(LOBBY_MESSAGES.notAuthorized, 403);

    const existing = await loadParticipant(
      context.supabase,
      data.tournamentId,
      context.userId,
      tournament.externalId,
    );
    if (existing.state === "joined") {
      return { state: "joined", message: LOBBY_MESSAGES.alreadyJoined };
    }

    const { providerFor } = await import("@/services/online/lichessOnlineProvider.server");
    const { saveParticipation } = await import("@/services/online/participants.server");
    const provider = providerFor(tournament.provider);
    const ref = { externalId: tournament.externalId, format: tournament.format };

    const status = await provider.getStatus(ref);
    if (status && !acceptsJoins(status.phase)) {
      throw serverError(LOBBY_MESSAGES.closed, 409);
    }

    // Already in on Lichess (a previous tab, or a manual join)? Reconcile
    // instead of issuing a second operation.
    const before = await provider.getParticipantState(
      ref,
      account.username,
      status?.phase ?? "unknown",
    );
    if (before === true) {
      await saveParticipation({
        tournamentId: tournament.id,
        profileId: context.userId,
        externalTournamentId: tournament.externalId,
        format: tournament.format,
        state: "joined",
        verified: true,
      });
      return { state: "joined", message: LOBBY_MESSAGES.alreadyJoined };
    }

    const { decryptStoredToken } = await import("@/services/lichess/lichess.server");
    const token = await decryptStoredToken(context.userId);
    if (!token) throw serverError(LOBBY_MESSAGES.notAuthorized, 403);

    // `pairMeAsap` only means anything on a *started* Arena. A pre-start
    // registration posts the plain documented body.
    const pairMeAsap = tournament.format === "arena" && status?.phase === "started";
    const outcome = await provider.join(ref, token, { pairMeAsap });
    if (!outcome.ok) {
      await saveParticipation({
        tournamentId: tournament.id,
        profileId: context.userId,
        externalTournamentId: tournament.externalId,
        format: tournament.format,
        state: "join_failed",
        failureReason: outcome.reason,
      });
      const { reportJoinFailure } = await import("@/services/online/joinDiagnostics.server");
      reportJoinFailure({
        tournamentId: tournament.id,
        externalTournamentId: tournament.externalId,
        format: tournament.format,
        phase: status?.phase ?? "unknown",
        lichessUsername: account.username,
        lichessUserId: account.username.trim().toLowerCase(),
        status: outcome.status,
        reason: outcome.reason,
        providerError: outcome.providerError,
        pairMeAsap,
      });
      if (outcome.reason === "not_authorized") {
        const { markNeedsReauthorization } = await import("@/services/lichess/lichess.server");
        await markNeedsReauthorization(context.userId);
      }
      throw serverError(describeJoinFailure(outcome.reason), 502);
    }

    // Lichess told us the account was already registered: that is the joined
    // state, recorded once — never a second participant row.
    if (outcome.alreadyJoined === true) {
      await saveParticipation({
        tournamentId: tournament.id,
        profileId: context.userId,
        externalTournamentId: tournament.externalId,
        format: tournament.format,
        state: "joined",
        verified: true,
      });
      const { forgetAuthorizedPlayer } = await import("@/services/online/liveAuthorization.server");
      forgetAuthorizedPlayer(context.userId, tournament.id);
      return { state: "joined", message: LOBBY_MESSAGES.alreadyJoined };
    }

    // Read participation back rather than trusting the join response.
    const after = await provider.getParticipantState(
      ref,
      account.username,
      status?.phase ?? "unknown",
    );

    // Pre-start, `/results` is legitimately empty and `after` is null. Lichess
    // still counts registered players in `nbPlayers`, so one status re-read
    // corroborates the join: a tournament reporting zero players right after
    // our own successful join did not register it.
    let registered: boolean | null = null;
    if (after === null) {
      const reread = await provider.getStatus(ref);
      registered = joinRegistered(reread?.players ?? null);
      // Diagnostics live in a server-only module so this file logs nothing at
      // all — the security tests pin that, and tokens can never leak through it.
      const { reportJoinCorroboration } = await import("@/services/online/joinDiagnostics.server");
      reportJoinCorroboration({
        externalTournamentId: tournament.externalId,
        format: tournament.format,
        phase: reread?.phase ?? status?.phase ?? "unknown",
        players: reread?.players ?? null,
        registered,
      });
    }

    const confirmed = after === true || registered === true;
    // "not_joined" only when Lichess actively contradicts the join.
    const state: ParticipantState =
      after === false || registered === false ? "not_joined" : "joined";
    await saveParticipation({
      tournamentId: tournament.id,
      profileId: context.userId,
      externalTournamentId: tournament.externalId,
      format: tournament.format,
      state,
      verified: confirmed,
    });
    // A fresh join must take effect at once, not after the remembered window.
    const { forgetAuthorizedPlayer } = await import("@/services/online/liveAuthorization.server");
    forgetAuthorizedPlayer(context.userId, tournament.id);
    return {
      state,
      message: state === "joined" ? LOBBY_MESSAGES.joined : LOBBY_MESSAGES.pending,
    };
  });

/** Withdraws the caller's own account from the external tournament. */
export const withdrawFromOnlineTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const tournament = await resolveTournament(context.supabase, data.tournamentId);
    if (!tournament.online || !tournament.externalId) {
      throw serverError(LOBBY_MESSAGES.notReady, 409);
    }

    const account = await loadAccount(context.supabase, context.userId);
    if (!account.connected || !account.username) {
      throw serverError(LOBBY_MESSAGES.notConnected, 400);
    }
    if (!account.playAuthorized) throw serverError(LOBBY_MESSAGES.notAuthorized, 403);

    const existing = await loadParticipant(
      context.supabase,
      data.tournamentId,
      context.userId,
      tournament.externalId,
    );
    if (existing.state !== "joined" && existing.state !== "join_pending") {
      return { state: existing.state, message: LOBBY_MESSAGES.withdrawn };
    }

    const { providerFor } = await import("@/services/online/lichessOnlineProvider.server");
    const { saveParticipation } = await import("@/services/online/participants.server");
    const { decryptStoredToken } = await import("@/services/lichess/lichess.server");
    const provider = providerFor(tournament.provider);
    const ref = { externalId: tournament.externalId, format: tournament.format };

    const token = await decryptStoredToken(context.userId);
    if (!token) throw serverError(LOBBY_MESSAGES.notAuthorized, 403);

    const outcome = await provider.withdraw(ref, token);
    if (!outcome.ok) {
      if (outcome.reason === "not_authorized") {
        const { markNeedsReauthorization } = await import("@/services/lichess/lichess.server");
        await markNeedsReauthorization(context.userId);
      }
      throw serverError(describeJoinFailure(outcome.reason), 502);
    }

    await saveParticipation({
      tournamentId: tournament.id,
      profileId: context.userId,
      externalTournamentId: tournament.externalId,
      format: tournament.format,
      state: "withdrawn",
      verified: true,
    });
    // A withdrawn player must not keep playing on a remembered authorization.
    const { forgetAuthorizedPlayer } = await import("@/services/online/liveAuthorization.server");
    forgetAuthorizedPlayer(context.userId, tournament.id);
    return { state: "withdrawn", message: LOBBY_MESSAGES.withdrawn };
  });

/* -------------------------------------------------------------------------- */
/* Organizer readiness                                                         */
/* -------------------------------------------------------------------------- */

export interface OnlineReadinessView extends ReadinessCounts {
  tournamentId: string;
  online: boolean;
  format: LobbyFormat;
  externalLinked: boolean;
  /**
   * False whenever roster registrations cannot be mapped to login accounts, so
   * the UI must label the lobby figures as lobby figures. It is never inferred
   * optimistically.
   */
  rosterLinked: boolean;
  note: string;
}

/**
 * Aggregate readiness for the organizer.
 *
 * Registration count comes from the roster. The Lichess/eligible/joined
 * figures come ONLY from real lobby records, because roster entries are not
 * linked to ChessManager login accounts in the current data model — they are
 * reported as lobby participants and never as whole-roster readiness.
 */
export const getOnlineReadiness = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ data, context }): Promise<OnlineReadinessView> => {
    const tournament = await resolveTournament(context.supabase, data.tournamentId);

    // Readiness aggregates other players' state — organizer capability only.
    const { callerCanManageTournament } = await import("@/services/online/tournamentRole");
    if (!(await callerCanManageTournament(context.supabase, data.tournamentId))) {
      throw serverError("Only the tournament organizer can see online readiness.", 403);
    }

    const { count: registered } = await context.supabase
      .from("tournament_players")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", data.tournamentId);

    const { data: rows } = await context.supabase
      .from("online_tournament_participants")
      .select("profile_id, state, external_tournament_id")
      .eq("tournament_id", data.tournamentId);

    // Participation rows from detached external tournaments are history: they
    // must not inflate readiness for the Arena that is actually linked now.
    const participants = (
      (rows ?? []) as {
        profile_id: string;
        state: string;
        external_tournament_id: string | null;
      }[]
    ).map((row) => ({
      ...row,
      state: effectiveParticipantState(
        isParticipantState(row.state) ? row.state : "not_joined",
        row.external_tournament_id,
        tournament.externalId,
      ),
    }));
    const profileIds = participants.map((row) => row.profile_id);

    let lichessLinked = 0;
    if (profileIds.length > 0) {
      const { count } = await context.supabase
        .from("player_lichess_accounts")
        .select("id", { count: "exact", head: true })
        .in("profile_id", profileIds)
        .eq("connection_status", "connected");
      lichessLinked = count ?? 0;
    }

    let eligible = lichessLinked;
    if (tournament.format === "swiss" && profileIds.length > 0) {
      const { chessManagerTeamId } = await import("@/services/lichess/lichessTeam.server");
      const teamId = chessManagerTeamId();
      if (!teamId) {
        eligible = 0;
      } else {
        const { count } = await context.supabase
          .from("lichess_team_memberships")
          .select("id", { count: "exact", head: true })
          .in("profile_id", profileIds)
          .eq("team_id", teamId)
          .eq("status", "member");
        eligible = count ?? 0;
      }
    }

    return {
      tournamentId: tournament.id,
      online: tournament.online,
      format: tournament.format,
      externalLinked: Boolean(tournament.externalId),
      registered: registered ?? 0,
      lichessLinked,
      eligible,
      joined: participants.filter((row) => row.state === "joined").length,
      // Roster entries carry no account link today; see the note.
      rosterLinked: false,
      note: READINESS_LOBBY_NOTE,
    };
  });
