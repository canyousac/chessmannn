// Online Tournaments, Phase 3 — organizer-facing provisioning server functions.
//
// Authorization: every function is `requireSupabaseAuth`, and every database
// call goes through `context.supabase`, so the Phase 2 RLS policies decide
// access — read needs `can_read_tournament`, write needs `can_write_tournament`.
// A user cannot provision a tournament belonging to another organization even
// by passing its id, because the insert/update simply does not pass RLS.
//
// Tokens: the Lichess access token is never read here. It is decrypted inside
// `lichess.server` / used inside `lichessTournament.server`, both of which are
// loaded dynamically inside handlers so nothing server-only leaks to the client.

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import {
  ARENA_TIME_CONTROL_PRESETS,
  DEFAULT_ARENA_TIME_CONTROL,
  PROVISIONING_MESSAGES,
  STALE_LINKING_MS,
  SWISS_BLOCKED_MESSAGE,
  decideProvisioning,
  hasOrganizerScope,
  isAuthorizationFailureStatus,
  arenaCreateInput,
  describeTimeControl,
  describeTimeControlProblem,
  isBoardApiTimeControl,
  lichessTournamentUrl,
  readStoredTimeControl,
  swissClockFrom,
  timeControlFromPresetId,
  timeControlPresetId,
  type ArenaTimeControl,
  type ProvisionableFormat,
} from "@/lib/lichess/provisioning";
import { ServerFnError } from "@/lib/server-error";
import { ONLINE_INTEGRATION_SELECT_COLS } from "@/services/online/online-tournaments.types";

/** Safe projection for the organizer UI. No tokens, no provider payloads. */
export interface OnlineProvisioningView {
  tournamentId: string;
  /** False for the historical offline tournaments — the card stays hidden. */
  online: boolean;
  /** Integration state as far as ChessManager knows it. */
  status: "none" | "draft" | "linking" | "linked" | "failed";
  externalTournamentId: string | null;
  externalTournamentType: string | null;
  externalUrl: string | null;
  linkedAt: string | null;
  /** Organizer's own Lichess authorization, as it affects this action. */
  lichessConnected: boolean;
  /**
   * True once a Lichess authorization requested with `tournament:write`
   * completed for this organizer. Derived from what ChessManager requested and
   * stored server-side, never from a provider-returned scope list and never
   * from a browser flag.
   */
  authorizationComplete: boolean;
  canCreate: boolean;
  needsAuthorization: boolean;
  /** Swiss stays closed until a Lichess team is configured. */
  swissAvailable: boolean;
  swissBlockedReason: string | null;
  /**
   * Server-derived: may this caller manage the tournament? Only then does the
   * organizer provisioning card render. A participant (cross-academy access
   * link) reads `false` and sees nothing organizer-related.
   */
  canManage: boolean;
  /**
   * The clock this tournament will be created with on Lichess (Phase 6). The
   * organizer sees it BEFORE pressing Create, and it is frozen once linked.
   */
  timeControl: { clockTime: number; clockIncrement: number; label: string };
  /** Preset ids the organizer may choose from; every one is Rapid or Classical. */
  timeControlOptions: { id: string; label: string }[];
  /** False once a Lichess tournament exists or a claim is in flight. */
  canEditTimeControl: boolean;
}

/** What a non-manager is allowed to learn: that there is nothing for them. */
function hiddenProvisioningView(tournamentId: string, online: boolean): OnlineProvisioningView {
  return {
    tournamentId,
    online,
    status: "none",
    externalTournamentId: null,
    externalTournamentType: null,
    externalUrl: null,
    linkedAt: null,
    lichessConnected: false,
    authorizationComplete: false,
    canCreate: false,
    needsAuthorization: false,
    swissAvailable: false,
    swissBlockedReason: null,
    canManage: false,
    timeControl: {
      ...DEFAULT_ARENA_TIME_CONTROL,
      label: describeTimeControl(DEFAULT_ARENA_TIME_CONTROL),
    },
    timeControlOptions: [],
    canEditTimeControl: false,
  };
}

/** Selectable presets, described once for the UI. */
function timeControlOptions(): { id: string; label: string }[] {
  return ARENA_TIME_CONTROL_PRESETS.map((preset) => ({
    id: preset.id,
    // A Blitz preset (10+0) must never be presented as Board API compatible.
    label: isBoardApiTimeControl(preset)
      ? describeTimeControl(preset)
      : `${describeTimeControl(preset)} — not Board API compatible`,
  }));
}

function externalUrlFor(type: unknown, id: unknown): string | null {
  if (typeof id !== "string" || !id) return null;
  return lichessTournamentUrl(type === "swiss" ? "swiss" : "arena", id);
}

async function loadTournament(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<{ id: string; name: string; mode: string; num_rounds: number }> {
  const { data } = await supabase
    .from("tournaments")
    .select("id, name, mode, num_rounds")
    .eq("id", tournamentId)
    .maybeSingle();
  if (!data) throw serverError("Tournament not found.", 404);
  return data as { id: string; name: string; mode: string; num_rounds: number };
}

async function loadIntegration(supabase: SupabaseClient, tournamentId: string) {
  const { data } = await supabase
    .from("online_tournament_integrations")
    .select(ONLINE_INTEGRATION_SELECT_COLS)
    .eq("tournament_id", tournamentId)
    .neq("status", "detached")
    .maybeSingle();
  return (data ?? null) as null | {
    id: string;
    status: string;
    external_tournament_id: string | null;
    external_tournament_type: string;
    metadata: Record<string, unknown> | null;
    updated_at: string;
  };
}

/* -------------------------------------------------------------------------- */
/* Read                                                                        */
/* -------------------------------------------------------------------------- */

/** Everything the organizer card needs, in one authenticated read. */
export const getOnlineProvisioning = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tournamentId: string }) => {
    if (!input || typeof input.tournamentId !== "string" || !input.tournamentId) {
      throw serverError("A tournament is required.", 400);
    }
    return { tournamentId: input.tournamentId };
  })
  .handler(async ({ data, context }): Promise<OnlineProvisioningView> => {
    const tournament = await loadTournament(context.supabase, data.tournamentId);

    // Role separation: provisioning is an organizer capability. A participant
    // can read the tournament (Phase 5 access link) but learns nothing about
    // the organizer's Lichess authorization.
    const { callerCanManageTournament } = await import("@/services/online/tournamentRole");
    const canManage = await callerCanManageTournament(context.supabase, data.tournamentId);
    if (!canManage) return hiddenProvisioningView(tournament.id, tournament.mode === "online");

    const integration = await loadIntegration(context.supabase, data.tournamentId);

    const { data: account } = await context.supabase
      .from("player_lichess_accounts")
      .select("connection_status, scopes")
      .eq("profile_id", context.userId)
      .maybeSingle();

    const connected = account?.connection_status === "connected";
    const authorized = connected && hasOrganizerScope(account?.scopes as string | null);

    const { lichessSwissTeamId } = await import("@/services/lichess/lichessTournament.server");
    const swissAvailable = Boolean(lichessSwissTeamId());

    const status = (integration?.status ?? "none") as OnlineProvisioningView["status"];
    const timeControl = readStoredTimeControl(integration?.metadata);

    return {
      tournamentId: tournament.id,
      online: tournament.mode === "online",
      status,
      externalTournamentId: integration?.external_tournament_id ?? null,
      externalTournamentType: integration?.external_tournament_type ?? null,
      externalUrl: externalUrlFor(
        integration?.external_tournament_type,
        integration?.external_tournament_id,
      ),
      linkedAt: status === "linked" ? (integration?.updated_at ?? null) : null,
      lichessConnected: connected,
      authorizationComplete: authorized,
      canCreate: tournament.mode === "online" && authorized && status !== "linked",
      needsAuthorization: !authorized,
      swissAvailable,
      swissBlockedReason: swissAvailable ? null : SWISS_BLOCKED_MESSAGE,
      canManage: true,
      timeControl: { ...timeControl, label: describeTimeControl(timeControl) },
      timeControlOptions: timeControlOptions(),
      canEditTimeControl: status !== "linked" && status !== "linking",
    };
  });

/* -------------------------------------------------------------------------- */
/* Create                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Creates the external tournament on Lichess and records the mapping.
 *
 * Idempotent by construction:
 *   - an already `linked` integration is returned untouched;
 *   - a fresh `linking` claim blocks a second concurrent attempt;
 *   - the Phase 2 partial unique index on `tournament_id` makes the claim
 *     atomic, so two tabs cannot both reach Lichess.
 * A row only reaches `linked` after Lichess confirms an external id, so a
 * failed call can never leave a false success behind.
 */
export const createLichessTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tournamentId: string; format?: ProvisionableFormat }) => {
    if (!input || typeof input.tournamentId !== "string" || !input.tournamentId) {
      throw serverError("A tournament is required.", 400);
    }
    const format: ProvisionableFormat = input.format === "swiss" ? "swiss" : "arena";
    return { tournamentId: input.tournamentId, format };
  })
  .handler(
    async ({
      data,
      context,
    }): Promise<{ externalTournamentId: string; externalUrl: string; reused: boolean }> => {
      const tournament = await loadTournament(context.supabase, data.tournamentId);
      const { callerCanManageTournament } = await import("@/services/online/tournamentRole");
      if (!(await callerCanManageTournament(context.supabase, data.tournamentId))) {
        throw serverError(PROVISIONING_MESSAGES.notManager, 403);
      }
      if (tournament.mode !== "online") throw serverError(PROVISIONING_MESSAGES.offline, 400);

      const existing = await loadIntegration(context.supabase, data.tournamentId);
      const decision = decideProvisioning(existing);

      if (decision.action === "reuse" && existing?.external_tournament_id) {
        return {
          externalTournamentId: existing.external_tournament_id,
          externalUrl:
            externalUrlFor(existing.external_tournament_type, existing.external_tournament_id) ??
            "",
          reused: true,
        };
      }
      if (decision.action === "in_progress") {
        throw serverError(PROVISIONING_MESSAGES.inProgress, 409);
      }

      // Authorization is checked BEFORE the claim so a missing grant never
      // leaves the tournament parked in `linking`.
      const { data: account } = await context.supabase
        .from("player_lichess_accounts")
        .select("connection_status, scopes")
        .eq("profile_id", context.userId)
        .maybeSingle();
      if (account?.connection_status !== "connected") {
        throw serverError(PROVISIONING_MESSAGES.notConnected, 400);
      }
      if (!hasOrganizerScope(account?.scopes as string | null)) {
        throw serverError(PROVISIONING_MESSAGES.needsAuthorization, 403);
      }

      const { lichessSwissTeamId } = await import("@/services/lichess/lichessTournament.server");
      const teamId = lichessSwissTeamId();
      if (data.format === "swiss" && !teamId) throw serverError(SWISS_BLOCKED_MESSAGE, 409);

      // --- claim the slot ----------------------------------------------------
      const claimedAt = new Date().toISOString();
      let integrationId = existing?.id ?? null;
      if (integrationId) {
        const { data: claimed } = await context.supabase
          .from("online_tournament_integrations")
          .update({ status: "linking", updated_at: claimedAt })
          .eq("id", integrationId)
          .eq("status", existing!.status)
          .select("id")
          .maybeSingle();
        if (!claimed) throw serverError(PROVISIONING_MESSAGES.inProgress, 409);
      } else {
        const { data: inserted, error } = await context.supabase
          .from("online_tournament_integrations")
          .insert({
            tournament_id: data.tournamentId,
            provider: "lichess",
            external_tournament_type: data.format,
            status: "linking",
          })
          .select("id")
          .maybeSingle();
        if (error || !inserted) {
          // Either RLS refused (not this organizer's tournament) or the partial
          // unique index rejected a concurrent claim. Re-read to tell them apart.
          const raced = await loadIntegration(context.supabase, data.tournamentId);
          if (raced?.status === "linked" && raced.external_tournament_id) {
            return {
              externalTournamentId: raced.external_tournament_id,
              externalUrl:
                externalUrlFor(raced.external_tournament_type, raced.external_tournament_id) ?? "",
              reused: true,
            };
          }
          if (raced) throw serverError(PROVISIONING_MESSAGES.inProgress, 409);
          throw serverError("You don't have permission to change this tournament.", 403);
        }
        integrationId = (inserted as { id: string }).id;
      }

      // --- talk to Lichess ---------------------------------------------------
      const { decryptStoredToken } = await import("@/services/lichess/lichess.server");
      const token = await decryptStoredToken(context.userId);
      if (!token) {
        await markFailed(context.supabase, integrationId, "authorization_unavailable");
        throw serverError(PROVISIONING_MESSAGES.needsAuthorization, 403);
      }

      const timeControl: ArenaTimeControl = readStoredTimeControl(existing?.metadata);

      // Phase 6 conformance: a stored clock is never silently rewritten, so the
      // refusal happens here — a clock whose games could not be played inside
      // ChessManager must not create a tournament on Lichess.
      const clockProblem = describeTimeControlProblem(timeControl);
      if (clockProblem) {
        await markFailed(context.supabase, integrationId, "time_control_not_playable");
        throw serverError(clockProblem, 400);
      }

      const { createArenaTournament, createSwissTournament } =
        await import("@/services/lichess/lichessTournament.server");

      let created;
      try {
        created =
          data.format === "swiss"
            ? await createSwissTournament(token, teamId!, {
                name: tournament.name,
                ...swissClockFrom(timeControl),
                nbRounds: tournament.num_rounds,
                rated: false,
              })
            : await createArenaTournament(token, arenaCreateInput(tournament.name, timeControl));
      } catch (error) {
        // The token is the only real authority on what it may do. A 401/403
        // here means it genuinely lacks tournament creation rights, so the
        // connection goes back to "Authorization required" instead of looping.
        // No external tournament exists, so no integration row is completed
        // and nothing is retried automatically.
        if (error instanceof ServerFnError && isAuthorizationFailureStatus(error.status)) {
          const { markNeedsReauthorization } = await import("@/services/lichess/lichess.server");
          await markNeedsReauthorization(context.userId);
          await markFailed(context.supabase, integrationId, "authorization_rejected");
          throw serverError(PROVISIONING_MESSAGES.reauthorize, 403);
        }
        await markFailed(context.supabase, integrationId, "provider_rejected");
        throw error instanceof Error ? error : serverError(PROVISIONING_MESSAGES.failed, 502);
      }

      // --- persist only after Lichess confirmed ------------------------------
      const { error: saveError } = await context.supabase
        .from("online_tournament_integrations")
        .update({
          status: "linked",
          external_tournament_id: created.externalId,
          external_tournament_type: created.format,
          metadata: {
            ...created.metadata,
            // Keep the chosen clock on the record: it is the configuration that
            // produced this external tournament.
            time_control: { ...timeControl },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", integrationId);

      if (saveError) {
        // The external tournament EXISTS. Never retry blindly: say so plainly
        // and leave the claim behind for diagnosis instead of creating twice.
        await markFailed(context.supabase, integrationId, "save_failed_after_create");
        throw serverError(
          `The tournament was created on Lichess (${created.externalId}) but we couldn't save the link. Please contact support before retrying.`,
          500,
        );
      }

      return {
        externalTournamentId: created.externalId,
        externalUrl: created.url,
        reused: false,
      };
    },
  );

/* -------------------------------------------------------------------------- */
/* Unlink                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Detaches the external integration mapping WITHOUT touching anything else.
 *
 * The row is moved to the Phase 2 `detached` status and kept as history
 * (including the old external id), which also releases the "one active
 * integration" unique index so a later, deliberate create can claim the slot.
 * Nothing is created on Lichess, no token is read, no Lichess API is called,
 * and roster rows are never queried here — the ChessManager tournament and
 * its players are completely untouched.
 *
 * Authorization: organizer only (`can_write_tournament`) + the Phase 2 RLS
 * policies on the
 * update, exactly like creation — only an organizer with write access to the
 * tournament can pass.
 */
export const unlinkLichessTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tournamentId: string }) => {
    if (!input || typeof input.tournamentId !== "string" || !input.tournamentId) {
      throw serverError("A tournament is required.", 400);
    }
    return { tournamentId: input.tournamentId };
  })
  .handler(async ({ data, context }): Promise<{ detached: true }> => {
    const tournament = await loadTournament(context.supabase, data.tournamentId);
    const { callerCanManageTournament } = await import("@/services/online/tournamentRole");
    if (!(await callerCanManageTournament(context.supabase, data.tournamentId))) {
      throw serverError(PROVISIONING_MESSAGES.notManager, 403);
    }
    if (tournament.mode !== "online") throw serverError(PROVISIONING_MESSAGES.offline, 400);

    const existing = await loadIntegration(context.supabase, data.tournamentId);
    if (!existing) throw serverError(PROVISIONING_MESSAGES.nothingToUnlink, 404);

    // A fresh `linking` claim means a creation round trip is in the air;
    // detaching underneath it could orphan a just-created external tournament.
    // Stale claims (crashed attempts) are safe to detach.
    if (existing.status === "linking") {
      const startedAt = Date.parse(existing.updated_at);
      const stale = Number.isFinite(startedAt) && Date.now() - startedAt > STALE_LINKING_MS;
      if (!stale) throw serverError(PROVISIONING_MESSAGES.inProgress, 409);
    }

    const { data: detached, error } = await context.supabase
      .from("online_tournament_integrations")
      .update({
        status: "detached",
        metadata: {
          ...(existing.metadata ?? {}),
          detached_at: new Date().toISOString(),
          detached_by: context.userId,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .eq("status", existing.status) // compare-and-swap: never detach a row that just changed
      .select("id")
      .maybeSingle();

    if (error) {
      throw serverError("You don't have permission to change this tournament.", 403);
    }
    if (!detached) {
      throw serverError(PROVISIONING_MESSAGES.inProgress, 409);
    }

    // Nobody keeps a live-game authorization for an external tournament that is
    // no longer linked, including across a relink to a new one.
    const { forgetTournamentAuthorizations } =
      await import("@/services/online/liveAuthorization.server");
    forgetTournamentAuthorizations(data.tournamentId);

    return { detached: true };
  });

/** Records a failed attempt without inventing an external id. */
async function markFailed(
  supabase: SupabaseClient,
  integrationId: string,
  reason: string,
): Promise<void> {
  try {
    await supabase
      .from("online_tournament_integrations")
      .update({
        status: "failed",
        metadata: { last_error: reason, failed_at: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      })
      .eq("id", integrationId);
  } catch {
    /* diagnostics only — the caller already has the real error */
  }
}

/* -------------------------------------------------------------------------- */
/* Time control configuration (Phase 6)                                        */
/* -------------------------------------------------------------------------- */

/**
 * Stores the organizer's chosen Arena clock for this online tournament.
 *
 * It lives in the integration record's `metadata` — the Phase 2 home for
 * provider-shaped settings — so no header column is added and the offline
 * tournament model is untouched. A `draft` row is created when nothing exists
 * yet; that is the same row the create flow later claims, so Phase 3
 * idempotency (one active integration, atomic claim) is unchanged.
 *
 * Refused once the external tournament exists or a claim is in flight: the
 * clock that produced a live Lichess tournament is never rewritten, and
 * nothing is recreated or replaced.
 */
export const setOnlineTimeControl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tournamentId: string; preset: string }) => {
    if (!input || typeof input.tournamentId !== "string" || !input.tournamentId) {
      throw serverError("A tournament is required.", 400);
    }
    const timeControl = timeControlFromPresetId(String(input.preset ?? ""));
    if (!timeControl) throw serverError("That time control is not available.", 400);
    return { tournamentId: input.tournamentId, timeControl };
  })
  .handler(async ({ data, context }): Promise<{ timeControl: ArenaTimeControl; label: string }> => {
    const tournament = await loadTournament(context.supabase, data.tournamentId);
    const { callerCanManageTournament } = await import("@/services/online/tournamentRole");
    if (!(await callerCanManageTournament(context.supabase, data.tournamentId))) {
      throw serverError(PROVISIONING_MESSAGES.notManager, 403);
    }
    if (tournament.mode !== "online") throw serverError(PROVISIONING_MESSAGES.offline, 400);

    const existing = await loadIntegration(context.supabase, data.tournamentId);
    if (existing && (existing.status === "linked" || existing.status === "linking")) {
      throw serverError(
        "This tournament is already on Lichess. The time control can no longer be changed.",
        409,
      );
    }

    const now = new Date().toISOString();
    if (existing) {
      const { data: saved, error } = await context.supabase
        .from("online_tournament_integrations")
        .update({
          metadata: { ...(existing.metadata ?? {}), time_control: { ...data.timeControl } },
          updated_at: now,
        })
        .eq("id", existing.id)
        .eq("status", existing.status)
        .select("id")
        .maybeSingle();
      if (error) throw serverError("You don't have permission to change this tournament.", 403);
      if (!saved) throw serverError(PROVISIONING_MESSAGES.inProgress, 409);
    } else {
      const { error } = await context.supabase.from("online_tournament_integrations").insert({
        tournament_id: data.tournamentId,
        provider: "lichess",
        external_tournament_type: "arena",
        status: "draft",
        metadata: { time_control: { ...data.timeControl } },
      });
      if (error) throw serverError("You don't have permission to change this tournament.", 403);
    }

    return { timeControl: data.timeControl, label: describeTimeControl(data.timeControl) };
  });

/** Exposed for the tests: the preset id of a stored control. */
export const presetIdOf = timeControlPresetId;
