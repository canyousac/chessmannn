import { resolveAcademyMembership } from "@/services/academy/academy.functions";
import { createServerFn } from "@tanstack/react-start";
import { isSlugConflict, SLUG_TAKEN_MESSAGE } from "@/lib/links/slug-conflict";
import { z } from "zod";
import { toUserMessage } from "@/lib/errors/user-error";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import {
  deriveRegistrationCode,
  normalizeRegistrationCode,
  pickAvailableRegistrationCode,
} from "@/lib/registration/numbering";
import { assertPermanentDeleteConfirmed } from "@/lib/tournaments/delete-guards";
import { serverError } from "@/lib/server-error";
import type { DeletionImpact } from "@/lib/deletion/permanent-delete";
import { tournamentDeletionImpact } from "@/services/deletion/deletion-impact";
import { deleteTournamentsCascade } from "@/services/deletion/cascade";
import { assertAcademyAdmin, assertAdminMembership } from "@/services/academy/academy.functions";
import {
  resolveOrbiterScope,
  scopeAllowsTournament,
  resolveStandingInOrganization,
  scopeTournamentIds,
} from "@/services/academy/orbiter-scope.server";
import { toIlikeTerm } from "@/lib/search";
import type { AssignmentInfo } from "@/services/academy/cross-org-assignments";
import { loadCrossOrgAssignments } from "@/services/academy/cross-org-assignments.server";
import { narrowTournamentForParticipant } from "@/lib/tournaments/participant-view";
import { deriveTournamentLifecycleStatus } from "@/lib/tournaments/lifecycle";
import { isArchivedRecord } from "@/lib/archive/filter";
import { gatherTournamentLifecycleSnapshot } from "./lifecycle.server";
import type { TournamentMode } from "@/services/online/online-tournaments.types";
import {
  isValidStatusTransition,
  searchTournamentsSchema,
  slugify,
  tournamentIdSchema,
  tournamentInputSchema,
  tournamentSettingsSchema,
} from "./tournaments.schema";

export type PairingSystem = "dutch_swiss" | "round_robin" | "manual";
export type TournamentStatus = "draft" | "registration" | "running" | "finished" | "archived";

export interface Tournament {
  id: string;
  organization_id: string;
  owner_id: string;
  name: string;
  slug: string;
  /** Stable prefix of the human-facing registration number (U12-0001). */
  registration_code: string | null;
  num_rounds: number;
  pairing_system: PairingSystem;
  /**
   * Offline (over the board) or online (played on an external provider).
   * Phase 2: rows created before the migration read back as 'offline'.
   */
  mode: TournamentMode;
  tiebreak_order: string[];
  status: TournamentStatus;
  is_public: boolean;
  current_round: number;
  /** Player display configuration; NULL = resolver fallback. */
  player_fields: string[] | null;
  /** NULL for standalone tournaments; set when the tournament is an event section. */
  event_id?: string | null;
  venue?: string | null;
  venue_address?: string | null;
  venue_maps_url?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  /** Set while archived (organizational only; lifecycle status is untouched). */
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
  player_count?: number;
  /** Set only for tournaments reached through an Arbiter grant in another organization. */
  assignment?: AssignmentInfo | null;
}

export const SELECT_COLS =
  "id, organization_id, owner_id, name, slug, registration_code, num_rounds, pairing_system, mode, tiebreak_order, status, is_public, current_round, player_fields, created_at, updated_at, event_id, venue, venue_address, venue_maps_url, start_date, end_date, archived_at";

export const listTournaments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => searchTournamentsSchema.parse(data))
  .handler(async ({ data: input, context }): Promise<Tournament[]> => {
    // Arbiters read the SAME list page, restricted server-side to the
    // tournaments their live access reaches (direct or via the event the
    // tournament belongs to right now). Staff keep the academy-wide list.
    const scope = await resolveOrbiterScope(context);
    // No home organization (cross-organization Arbiter only): no own rows,
    // just explicit grants below.
    const organizationId = scope
      ? scope.academyId
      : (await resolveAcademyMembership(context))
        ? (await getCurrentOrganization(context)).id
        : null;
    const term = toIlikeTerm(input?.search);
    // Loose structural type: the PostgREST builder generics are too deep to infer here.
    type FilterableQuery = {
      or: (f: string) => FilterableQuery;
      eq: (c: string, v: string) => FilterableQuery;
      neq: (c: string, v: string) => FilterableQuery;
      is: (c: string, v: null) => FilterableQuery;
    };
    const applyFilters = <Q>(q: Q): Q => {
      let next = q as unknown as FilterableQuery;
      // Search matches the name or slug, case-insensitive.
      if (term) next = next.or(`name.ilike.%${term}%,slug.ilike.%${term}%`);
      if (input?.status === "archived") {
        next = next.or("archived_at.not.is.null,status.eq.archived");
      } else if (input?.status) next = next.eq("status", input.status);
      else if (!input?.includeArchived) {
        next = next.is("archived_at", null).neq("status", "archived");
      }
      return next as unknown as Q;
    };
    const toTournament = (r: unknown): Tournament => {
      const { tournament_players, ...rest } = r as Tournament & {
        tournament_players: { count: number }[];
      };
      return { ...(rest as Tournament), player_count: tournament_players?.[0]?.count ?? 0 };
    };

    let own: Tournament[] = [];
    if (organizationId && (!scope || scope.tournaments.length > 0)) {
      let query = context.supabase
        .from("tournaments")
        .select(`${SELECT_COLS}, tournament_players(count)`)
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false });
      if (scope) query = query.in("id", scopeTournamentIds(scope));
      const { data, error } = await applyFilters(query);
      if (error) throw new Error(error.message);
      own = (data ?? []).map(toTournament);
    }
    if (!input?.includeAssigned && organizationId) return own;

    // Cross-organization Arbiter grants, loaded separately and merged; RLS
    // (tournaments_select_orbiter) still gates every row.
    const assigned = await loadCrossOrgAssignments(context, organizationId);
    const ids = [...assigned.tournaments.keys()].filter((id) => !own.some((t) => t.id === id));
    if (ids.length === 0) return own;
    const { data, error } = await applyFilters(
      context.supabase
        .from("tournaments")
        .select(`${SELECT_COLS}, tournament_players(count)`)
        .in("id", ids),
    );
    if (error) throw new Error(error.message);
    const extra = (data ?? []).map((r) => {
      const t = toTournament(r);
      return { ...t, assignment: assigned.tournaments.get(t.id) ?? null };
    });
    return [...own, ...extra].sort((a, b) => b.created_at.localeCompare(a.created_at));
  });

const slugParamSchema = z.object({ slug: z.string().min(1) });

export const getTournamentBySlug = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => slugParamSchema.parse(data))
  .handler(async ({ data, context }): Promise<Tournament> => {
    const { data: row, error } = await context.supabase
      .from("tournaments")
      .select(SELECT_COLS)
      .eq("slug", data.slug)
      .single();
    if (error) throw new Error(error.message);
    const tournament = row as Tournament;
    // Same canonical page for everyone, but an Arbiter only gets the
    // tournaments their live access reaches — a guessed slug is a 404.
    // Judged by the caller's standing in THIS tournament's organization, not
    // by their oldest membership elsewhere (which used to 404 cross-org grants).
    const standing = await resolveStandingInOrganization(context, tournament.organization_id);
    if (standing.kind === "orbiter" && !scopeAllowsTournament(standing.scope, tournament.id)) {
      throw serverError("Not found", 404);
    }
    // A cross-academy participant reaches this row only through their
    // participant link, so they get the player projection, never the
    // organizer one. Staff and Arbiters (can_write_tournament) are unchanged.
    if (!tournament.is_public) {
      const { data: manageable } = await context.supabase.rpc("can_write_tournament", {
        _tournament_id: tournament.id,
      });
      if (manageable === false) return narrowTournamentForParticipant(tournament);
    }
    return tournament;
  });

async function pickAvailableSlug(
  supabase: {
    from: (t: string) => {
      select: (c: string) => {
        eq: (col: string, v: string) => { maybeSingle: () => Promise<{ data: unknown }> };
      };
    };
  },
  base: string,
): Promise<string> {
  const stem = base || "tournament";
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? stem : `${stem}-${i + 1}`;
    const { data } = await supabase
      .from("tournaments")
      .select("id")
      .eq("slug", candidate)
      .maybeSingle();
    if (!data) return candidate;
  }
  return `${stem}-${Date.now().toString(36)}`;
}

/**
 * Resolves a registration code that is free inside the organization. The value
 * is stored once and never recomputed, so renaming a tournament later cannot
 * change registration numbers that were already issued.
 */
async function pickOrganizationRegistrationCode(
  supabase: {
    from: (t: string) => {
      select: (c: string) => {
        eq: (
          col: string,
          v: string,
        ) => Promise<{ data: { registration_code: string | null }[] | null }>;
      };
    };
  },
  organizationId: string,
  desired: string,
): Promise<string> {
  const { data } = await supabase
    .from("tournaments")
    .select("registration_code")
    .eq("organization_id", organizationId);
  const taken = (data ?? [])
    .map((r) => r.registration_code)
    .filter((c): c is string => typeof c === "string");
  return pickAvailableRegistrationCode(desired, taken);
}

export const createTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<Tournament> => {
    const org = await getCurrentOrganization(context);
    const desired = data.slug ?? slugify(data.name);
    const slug = await pickAvailableSlug(
      context.supabase as unknown as Parameters<typeof pickAvailableSlug>[0],
      desired,
    );
    const registration_code = await pickOrganizationRegistrationCode(
      context.supabase as unknown as Parameters<typeof pickOrganizationRegistrationCode>[0],
      org.id,
      data.registration_code ?? deriveRegistrationCode(data.name),
    );
    // Slug uniqueness is global, but the availability probe above runs under
    // RLS and cannot see other organizations' rows. A collision is therefore
    // expected occasionally: retry with a fresh suffix instead of surfacing the
    // database's unique-constraint error to the organizer.
    let lastError: { message: string; code?: string } | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = attempt === 0 ? slug : `${slug}-${Math.random().toString(36).slice(2, 6)}`;
      const { data: row, error } = await context.supabase
        .from("tournaments")
        .insert({
          organization_id: org.id,
          registration_code,
          owner_id: context.userId,
          name: data.name.trim(),
          slug: candidate,
          num_rounds: data.num_rounds,
          pairing_system: data.pairing_system,
          // Defaults to 'offline' in the schema and in the database, so
          // nothing about existing offline creation changes.
          mode: data.mode,
          tiebreak_order: data.tiebreak_order,
          is_public: data.is_public,
          player_fields: data.player_fields ?? null,
          event_id: data.event_id ?? null,
          venue: data.venue ?? null,
          venue_address: data.venue_address ?? null,
          venue_maps_url: data.venue_maps_url ?? null,
          start_date: data.start_date ?? null,
          end_date: data.end_date ?? null,
        })
        .select(SELECT_COLS)
        .single();
      if (!error) return row as Tournament;
      lastError = error;
      const duplicateSlug =
        error.code === "23505" || /duplicate key|unique constraint/i.test(error.message);
      if (!duplicateSlug) break;
      console.error("[createTournament] slug collision, retrying", error);
    }
    throw new Error(
      toUserMessage(lastError, "We couldn't create the tournament. Please try again."),
    );
  });

export const updateTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentSettingsSchema.parse(data))
  .handler(async ({ data, context }): Promise<Tournament> => {
    // Settings are structural: staff only, never an Arbiter (see Sprint 4 audit).
    await authorizeTournamentOperation(context, data.id, "overview.update");
    const patch = Object.fromEntries(
      Object.entries(data.patch).filter(([, v]) => v !== undefined),
    ) as Record<string, unknown>;

    if (patch.status) {
      const { data: current, error: curErr } = await context.supabase
        .from("tournaments")
        .select("status")
        .eq("id", data.id)
        .single();
      if (curErr) throw new Error(curErr.message);
      const from = (current as { status: TournamentStatus }).status;
      const to = patch.status as TournamentStatus;
      if (!isValidStatusTransition(from, to)) {
        throw new Error(`Invalid status transition ${from} → ${to}`);
      }
    }

    if (typeof patch.name === "string") patch.name = patch.name.trim();
    if (typeof patch.registration_code === "string") {
      // Normalised here and locked in the database once a number was issued.
      patch.registration_code = normalizeRegistrationCode(patch.registration_code);
    }

    const { data: row, error } = await context.supabase
      .from("tournaments")
      .update(patch)
      .eq("id", data.id)
      .select(SELECT_COLS)
      .single();
    if (error) {
      if (isSlugConflict(error)) throw new Error(SLUG_TAKEN_MESSAGE);
      if (error.message.includes("REGISTRATION_CODE_LOCKED")) {
        throw new Error(
          "The registration code is locked: registration numbers have already been issued for this tournament, and changing it would alter them.",
        );
      }
      throw new Error(error.message);
    }
    return row as Tournament;
  });

const idSchema = z.object({ id: z.guid() });

const permanentDeleteSchema = z.object({
  id: z.guid(),
  /** The exact word the organizer typed in the destructive confirmation. */
  confirmation: z.string(),
});

/**
 * Real dependency counts shown in the permanent-delete confirmation, so the
 * organizer sees the true scope (rounds, pairings, sign-ups, payments) before
 * typing DELETE. Read-only.
 */
export const getTournamentDeletionImpact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => idSchema.parse(data))
  .handler(async ({ data, context }): Promise<DeletionImpact> => {
    await authorizeTournamentOperation(context, data.id, "overview.update");
    return tournamentDeletionImpact(context.supabase, [data.id]);
  });

/**
 * Permanent, cascading delete of one tournament.
 *
 * Removed: the tournament row plus everything scoped to it — rounds, pairings,
 * results, standings, check-ins, playoff/final-result data, enrolments,
 * tournament registration forms, their submissions and the payment records that
 * belong to them (payments cascade from both the tournament and its
 * submissions). Registration rows are deleted explicitly because
 * `registrations.form_id` is `ON DELETE RESTRICT`.
 *
 * Never removed: global players, club memberships, player avatars.
 *
 * Gated on three things the UI cannot fake: an authorized organizer for this
 * tournament, an active academy admin/owner (permanent cascade deletion is
 * admin-level), and the typed DELETE confirmation.
 */
export const deleteTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => permanentDeleteSchema.parse(data))
  .handler(async ({ data, context }) => {
    assertPermanentDeleteConfirmed(data.confirmation);
    const auth = await authorizeTournamentOperation(context, data.id, "overview.update");
    // Admin of THIS tournament's organization — an owner elsewhere who is only
    // an Arbiter here never passes (cross-organization grants are not admin).
    assertAdminMembership(auth.membership);
    await assertAcademyAdmin(context);

    const { error: readError } = await context.supabase
      .from("tournaments")
      .select("id")
      .eq("id", data.id)
      .single();
    if (readError) throw new Error(readError.message);

    await deleteTournamentsCascade(context.supabase, [data.id]);

    // The row must really be gone, otherwise the tournament keeps reserving its
    // slug while the UI reports a successful permanent delete (same failure
    // class fixed for events).
    const { data: still } = await context.supabase
      .from("tournaments")
      .select("id")
      .eq("id", data.id)
      .maybeSingle();
    if (still) {
      throw serverError(
        "This tournament could not be deleted. It may already have been removed, or you may not have permission to delete it.",
        409,
      );
    }
    return { ok: true as const };
  });

/**
 * Archiving is an organizational action only: it sets `archived_at` /
 * `archived_by` and never touches `status`, `is_public`, the slug, rounds,
 * results, registrations or payments. Public pages keep following the
 * existing publication rules, and the parent event stays visible.
 *
 * Gated the same way as permanent delete minus the typed confirmation: an
 * authorized organizer for this tournament and an active academy admin/owner,
 * both verified server-side. Archive never calls the delete path.
 */
export const archiveTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<Tournament> => {
    const auth = await authorizeTournamentOperation(context, data.id, "overview.update");
    assertAdminMembership(auth.membership);
    await assertAcademyAdmin(context);

    const { data: current, error: readError } = await context.supabase
      .from("tournaments")
      .select(SELECT_COLS)
      .eq("id", data.id)
      .single();
    if (readError) throw new Error(readError.message);
    const existing = current as Tournament;
    if (isArchivedRecord(existing)) return existing; // idempotent

    const { data: row, error } = await context.supabase
      .from("tournaments")
      .update({ archived_at: new Date().toISOString(), archived_by: context.userId })
      .eq("id", data.id)
      .is("archived_at", null)
      .select(SELECT_COLS)
      .single();
    if (error) throw new Error(error.message);
    return row as Tournament;
  });

/**
 * Restores an archived tournament by clearing `archived_at`; its lifecycle
 * status is left exactly as it was. Rows archived by the legacy behavior
 * (status = 'archived') get a lifecycle status derived from their facts.
 */
export const restoreTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<Tournament> => {
    const auth = await authorizeTournamentOperation(context, data.id, "overview.update");
    assertAdminMembership(auth.membership);
    await assertAcademyAdmin(context);

    const { data: current, error: readError } = await context.supabase
      .from("tournaments")
      .select(SELECT_COLS)
      .eq("id", data.id)
      .single();
    if (readError) throw new Error(readError.message);
    const existing = current as Tournament;
    if (!isArchivedRecord(existing)) {
      throw serverError("This tournament is not archived.", 409);
    }

    const patch: { archived_at: null; archived_by: null; status?: TournamentStatus } = {
      archived_at: null,
      archived_by: null,
    };
    if (existing.status === "archived") {
      const snapshot = await gatherTournamentLifecycleSnapshot(context.supabase, data.id);
      patch.status = deriveTournamentLifecycleStatus(
        snapshot?.facts ?? {
          storedStatus: existing.status,
          numRounds: existing.num_rounds,
          roundsStarted: 0,
          roundsCompleted: 0,
        },
      );
    }

    const { data: row, error } = await context.supabase
      .from("tournaments")
      .update(patch)
      .eq("id", data.id)
      .select(SELECT_COLS)
      .single();
    if (error) throw new Error(error.message);
    return row as Tournament;
  });
