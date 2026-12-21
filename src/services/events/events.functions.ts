import {
  eventRestoreStatusPatch,
  isArchivedRecord,
  LEGACY_STATUS_REQUIRED_MESSAGE,
} from "@/lib/archive/filter";
import { createServerFn } from "@tanstack/react-start";
import { isSlugConflict, SLUG_TAKEN_MESSAGE } from "@/lib/links/slug-conflict";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { loadCrossOrgAssignments } from "@/services/academy/cross-org-assignments.server";
import {
  attachTournamentSchema,
  detachTournamentSchema,
  duplicateEventSchema,
  eventIdSchema,
  eventRestoreSchema,
  eventInputSchema,
  eventPermanentDeleteSchema,
  eventRegistrationSchema,
  searchEventsSchema,
  slugify,
  updateEventSchema,
} from "./events.schema";
import {
  duplicateEventName,
  planSharedRegistration,
  scoreboardFromPairings,
  pickChampion,
} from "./event-helpers";
import { assertPermanentDeleteConfirmed } from "@/lib/tournaments/delete-guards";
import type { DeletionImpact } from "@/lib/deletion/permanent-delete";
import { eventDeletionImpact } from "@/services/deletion/deletion-impact";
import { deleteEventRegistrationData, deleteTournamentsCascade } from "@/services/deletion/cascade";
import { assertAcademyAdmin, resolveAcademyMembership } from "@/services/academy/academy.functions";
import {
  resolveOrbiterScope,
  resolveStandingInOrganization,
  scopeAllowsEvent,
  scopeAllowsTournament,
  scopeTournamentIds,
} from "@/services/academy/orbiter-scope.server";
import { decideEventRead, decideSectionRead } from "@/services/academy/event-access";
import type {
  EventRecord,
  EventSection,
  EventSectionStats,
  EventStatus,
  EventSummary,
} from "./events.types";
import { isTournamentCompleted } from "@/services/tournament/status";
import {
  classifyEventInsertConflict,
  eventNameConflictMessage,
  nextEventSlugCandidate,
  EVENT_DELETE_NOT_APPLIED,
  EVENT_SECTIONS_NOT_DELETED,
  type ConflictingEvent,
} from "./event-name-conflicts";
import { serverError } from "@/lib/server-error";
import { toUserMessage } from "@/lib/errors/user-error";
import { toIlikeTerm } from "@/lib/search";

const EVENT_COLUMNS =
  "id, organization_id, name, slug, description, venue, venue_address, venue_maps_url, city, country, start_date, end_date, website, contact_email, status, archived_at, created_by, created_at, updated_at";

const SECTION_COLUMNS =
  "id, name, slug, status, is_public, num_rounds, current_round, pairing_system, venue, start_date, end_date";

type MinimalClient = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, value: string) => { maybeSingle: () => Promise<{ data: unknown }> };
    };
  };
};

async function pickAvailableEventSlug(supabase: MinimalClient, base: string): Promise<string> {
  const stem = base || "event";
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? stem : `${stem}-${i + 1}`;
    const { data } = await supabase.from("events").select("id").eq("slug", candidate).maybeSingle();
    if (!data) return candidate;
  }
  return `${stem}-${Date.now().toString(36)}`;
}

type AuthCtx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

async function isGlobalAdmin(context: AuthCtx): Promise<boolean> {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  return !error && data === true;
}

/**
 * Event-level read authorization, judged by the caller's standing in the
 * EVENT's own organization (never their oldest membership elsewhere).
 * Returns the section ids the caller may see, or `null` for all sections.
 * Throws 404 when the caller has no right to the event shell.
 */
export async function authorizeEventAccess(
  context: AuthCtx,
  event: { id: string; organization_id: string },
): Promise<{ sectionIds: string[] | null }> {
  const standing = await resolveStandingInOrganization(context, event.organization_id);
  const crossOrg = standing.kind === "none" ? await loadCrossOrgAssignments(context, null) : null;
  const decision = decideEventRead({
    eventId: event.id,
    standing:
      standing.kind === "orbiter"
        ? {
            kind: "orbiter",
            visibleEventIds: standing.scope.visibleEventIds,
            tournaments: standing.scope.tournaments.map((t) => ({ id: t.id, eventId: t.eventId })),
          }
        : standing.kind === "staff"
          ? { kind: "staff" }
          : {
              kind: "none",
              grantedEventIds: crossOrg ? [...crossOrg.events.keys()] : [],
              tournaments: (crossOrg?.tournamentRefs ?? []).map((t) => ({
                id: t.id,
                eventId: t.event_id,
              })),
            },
    globalAdmin: standing.kind === "none" ? await isGlobalAdmin(context) : false,
  });
  if (!decision.allowed) throw serverError("Not found", 404);
  return { sectionIds: decision.sectionIds };
}

async function loadEventOrganization(
  context: AuthCtx,
  eventId: string,
): Promise<{ id: string; organization_id: string }> {
  const { data, error } = await context.supabase
    .from("events")
    .select("id, organization_id")
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw serverError("Not found", 404);
  return data as { id: string; organization_id: string };
}

export const listEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => searchEventsSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventSummary[]> => {
    // Arbiters see the same Events list, narrowed server-side to the events
    // their live access reaches; the section count they see is the number of
    // sections they may actually open.
    const scope = await resolveOrbiterScope(context);
    // A user with only cross-organization Arbiter grants has no home
    // organization: they get no "own" rows, only their explicit grants.
    const organizationId = scope
      ? scope.academyId
      : (await resolveAcademyMembership(context))
        ? (await getCurrentOrganization(context)).id
        : null;
    const term = toIlikeTerm(data?.search);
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
      if (data?.status === "archived") {
        next = next.or("archived_at.not.is.null,status.eq.archived");
      } else if (data?.status) next = next.eq("status", data.status);
      else if (!data?.includeArchived) {
        next = next.is("archived_at", null).neq("status", "archived");
      }
      return next as unknown as Q;
    };
    const split = (row: unknown) => {
      const { tournaments, ...rest } = row as EventRecord & {
        tournaments: { count: number }[] | null;
      };
      return { record: rest as EventRecord, count: tournaments?.[0]?.count ?? 0 };
    };

    let own: EventSummary[] = [];
    if (organizationId && (!scope || scope.visibleEventIds.length > 0)) {
      let q = context.supabase
        .from("events")
        .select(`${EVENT_COLUMNS}, tournaments(count)`)
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false });
      if (scope) q = q.in("id", scope.visibleEventIds);
      const { data: rows, error } = await applyFilters(q);
      if (error) throw new Error(error.message);
      own = (rows ?? []).map((row) => {
        const { record, count } = split(row);
        const sectionCount = scope
          ? scope.tournaments.filter((t) => t.eventId === record.id).length
          : count;
        return { ...record, section_count: sectionCount };
      });
    }
    if (!data?.includeAssigned && organizationId) return own;

    // Events reached only through an EVENT-level Arbiter grant in another
    // organization; RLS (events_select_orbiter) still gates every row.
    const assigned = await loadCrossOrgAssignments(context, organizationId);
    const ids = [...assigned.events.keys()].filter((id) => !own.some((e) => e.id === id));
    if (ids.length === 0) return own;
    const { data: rows, error } = await applyFilters(
      context.supabase.from("events").select(`${EVENT_COLUMNS}, tournaments(count)`).in("id", ids),
    );
    if (error) throw new Error(error.message);
    const extra = (rows ?? []).map((row) => {
      const { record } = split(row);
      return {
        ...record,
        section_count: assigned.tournamentRefs.filter((t) => t.event_id === record.id).length,
        assignment: assigned.events.get(record.id) ?? null,
      };
    });
    return [...own, ...extra].sort((a, b) => b.created_at.localeCompare(a.created_at));
  });

export const getEvent = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventSummary> => {
    const { data: row, error } = await context.supabase
      .from("events")
      .select(`${EVENT_COLUMNS}, tournaments(count)`)
      .eq("id", data.id)
      .single();
    if (error) throw new Error(error.message);
    const { tournaments, ...rest } = row as EventRecord & {
      tournaments: { count: number }[] | null;
    };
    const record = rest as EventRecord;
    const { sectionIds } = await authorizeEventAccess(context, record);
    const sectionCount = sectionIds ? sectionIds.length : (tournaments?.[0]?.count ?? 0);
    return { ...record, section_count: sectionCount };
  });

export const createEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventRecord> => {
    const org = await getCurrentOrganization(context);
    const name = data.name.trim();
    const base = await pickAvailableEventSlug(
      context.supabase as unknown as MinimalClient,
      data.slug ?? slugify(name),
    );

    // The slug is unique across every organization, but the probe above runs
    // under RLS and cannot see other organizations' events, so a collision is
    // expected occasionally: retry with a fresh suffix rather than telling the
    // organizer their name is taken. A name collision is a real, in-org rule
    // and gets an explicit message that also covers archived events.
    let lastError: { code?: string; message: string; details?: string; hint?: string } | null =
      null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = nextEventSlugCandidate(base, attempt);
      const { data: row, error } = await context.supabase
        .from("events")
        .insert({
          organization_id: org.id,
          created_by: context.userId,
          name,
          slug,
          description: data.description ?? null,
          venue: data.venue ?? null,
          venue_address: data.venue_address ?? null,
          venue_maps_url: data.venue_maps_url ?? null,
          city: data.city ?? null,
          country: data.country ?? null,
          start_date: data.start_date ?? null,
          end_date: data.end_date ?? null,
          website: data.website ?? null,
          contact_email: data.contact_email ?? null,
          status: data.status,
        })
        .select(EVENT_COLUMNS)
        .single();
      if (!error) return row as EventRecord;
      lastError = error;
      const conflict = classifyEventInsertConflict(error);
      if (conflict === "name") {
        const { data: existing } = await context.supabase
          .from("events")
          .select("name, status")
          .eq("organization_id", org.id)
          .ilike("name", name)
          .maybeSingle();
        throw serverError(
          eventNameConflictMessage(name, (existing as ConflictingEvent | null) ?? null),
          409,
        );
      }
      if (conflict !== "slug") break;
      console.error("[createEvent] event slug collision, retrying", error);
    }
    throw new Error(toUserMessage(lastError, "We couldn't create the event. Please try again."));
  });

export const updateEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateEventSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventRecord> => {
    const patch = { ...data.patch } as Record<string, unknown>;
    if (typeof patch.name === "string") patch.name = patch.name.trim();
    const { data: row, error } = await context.supabase
      .from("events")
      .update(patch)
      .eq("id", data.id)
      .select(EVENT_COLUMNS)
      .single();
    if (error) throw new Error(isSlugConflict(error) ? SLUG_TAKEN_MESSAGE : error.message);
    // Publishing the event publishes its attached tournaments with it: a
    // public event page links to every section, so a section still marked
    // offline would dead-end visitors. Only the publish direction cascades —
    // taking the event offline never hides a tournament the organizer may be
    // sharing standalone.
    if (typeof patch.status === "string" && patch.status !== "draft") {
      const { error: cascadeError } = await context.supabase
        .from("tournaments")
        .update({ is_public: true })
        .eq("event_id", data.id)
        .eq("is_public", false);
      if (cascadeError) throw new Error(cascadeError.message);
    }
    return row as EventRecord;
  });

/**
 * Archiving is an organizational action only: it sets `archived_at` /
 * `archived_by` on the event and never touches its `status` or any section.
 * Sections keep their own lifecycle and public pages; the management list
 * hides them with their archived parent (see src/lib/archive/filter.ts).
 *
 * Gated the same way as permanent delete: an active academy admin/owner and
 * organization ownership of the event, verified server-side.
 */
export const archiveEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventRecord> => {
    await assertAcademyAdmin(context);
    const org = await getCurrentOrganization(context);
    const { data: existing, error: readError } = await context.supabase
      .from("events")
      .select(EVENT_COLUMNS)
      .eq("id", data.id)
      .eq("organization_id", org.id)
      .single();
    if (readError) throw new Error(readError.message);
    const current = existing as EventRecord;
    if (isArchivedRecord(current)) return current; // idempotent

    const { data: row, error } = await context.supabase
      .from("events")
      .update({ archived_at: new Date().toISOString(), archived_by: context.userId })
      .eq("id", data.id)
      .eq("organization_id", org.id)
      .is("archived_at", null)
      .select(EVENT_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row as EventRecord;
  });

/**
 * Restores an archived event by clearing `archived_at`; its status is left as
 * it was. Events archived by the legacy behavior (status = 'archived') lost
 * their previous status, so the organizer must choose it explicitly — the
 * server never infers or auto-publishes one.
 */
export const restoreEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventRestoreSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventRecord> => {
    await assertAcademyAdmin(context);
    const org = await getCurrentOrganization(context);
    const { data: existing, error: readError } = await context.supabase
      .from("events")
      .select("status, archived_at")
      .eq("id", data.id)
      .eq("organization_id", org.id)
      .single();
    if (readError) throw new Error(readError.message);
    const current = existing as { status: EventStatus; archived_at: string | null };
    if (!isArchivedRecord(current)) {
      throw serverError("This event is not archived.", 409);
    }

    const statusPatch = eventRestoreStatusPatch(current, data.status);
    if ("error" in statusPatch) throw serverError(LEGACY_STATUS_REQUIRED_MESSAGE, 409);
    const patch: { archived_at: null; archived_by: null; status?: EventStatus } = {
      archived_at: null,
      archived_by: null,
      ...statusPatch,
    };

    const { data: row, error } = await context.supabase
      .from("events")
      .update(patch)
      .eq("id", data.id)
      .eq("organization_id", org.id)
      .select(EVENT_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row as EventRecord;
  });

/** Tournament ids attached to the event, scoped to the caller's organization. */
async function eventTournamentIds(
  context: { supabase: import("@supabase/supabase-js").SupabaseClient },
  eventId: string,
  organizationId: string,
): Promise<string[]> {
  const { data, error } = await context.supabase
    .from("tournaments")
    .select("id")
    .eq("event_id", eventId)
    .eq("organization_id", organizationId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string }[]).map((row) => row.id);
}

/**
 * Real dependency counts for the permanent-delete confirmation of an event:
 * its tournaments and their rounds/pairings, its registration forms, their
 * submissions and payment records. Read-only.
 */
export const getEventDeletionImpact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<DeletionImpact> => {
    const org = await getCurrentOrganization(context);
    const { error: readError } = await context.supabase
      .from("events")
      .select("id")
      .eq("id", data.id)
      .eq("organization_id", org.id)
      .single();
    if (readError) throw new Error(readError.message);
    const tournamentIds = await eventTournamentIds(context, data.id, org.id);
    return eventDeletionImpact(context.supabase, data.id, tournamentIds);
  });

/**
 * Permanent, cascading delete of an event.
 *
 * Removed: the event, every tournament attached to it and all data scoped to
 * those tournaments (rounds, pairings, results, check-ins, enrolments), the
 * event's registration forms, their submissions and the payment records
 * belonging to them.
 *
 * Never removed: global players, club memberships, player avatars, and any
 * tournament that is not attached to this event.
 *
 * Gated on an active academy admin/owner, organization ownership of the event,
 * and the typed DELETE confirmation.
 */
export const deleteEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventPermanentDeleteSchema.parse(data))
  .handler(async ({ data, context }) => {
    assertPermanentDeleteConfirmed(data.confirmation);
    await assertAcademyAdmin(context);
    const org = await getCurrentOrganization(context);
    const { error: readError } = await context.supabase
      .from("events")
      .select("id")
      .eq("id", data.id)
      .eq("organization_id", org.id)
      .single();
    if (readError) throw new Error(readError.message);

    // Only tournaments actually attached to this event, resolved inside the
    // organization scope — never anything else in the directory.
    const tournamentIds = await eventTournamentIds(context, data.id, org.id);

    // Leaf-first: section data, then the sections, then the event's own
    // registration data, then the event row itself.
    await deleteTournamentsCascade(context.supabase, tournamentIds);
    await deleteEventRegistrationData(context.supabase, data.id);

    // The sections must really be gone before the event row is removed:
    // `tournaments.event_id` is ON DELETE SET NULL, so deleting the event while
    // a section survived would silently orphan that tournament.
    const remaining = await eventTournamentIds(context, data.id, org.id);
    if (remaining.length > 0) throw serverError(EVENT_SECTIONS_NOT_DELETED, 409);

    // Confirm the row was actually removed. Without this a delete that matches
    // zero rows (permissions, already gone) reported success while the event
    // kept holding its name and slug — the "this already exists" report.
    const { data: deleted, error } = await context.supabase
      .from("events")
      .delete()
      .eq("id", data.id)
      .eq("organization_id", org.id)
      .select("id");
    if (error) throw new Error(error.message);
    if (!deleted || deleted.length === 0) throw serverError(EVENT_DELETE_NOT_APPLIED, 409);
    return { ok: true as const };
  });

/**
 * Duplicates the event metadata. Sections are optionally re-created as empty
 * draft tournaments — never with players, rounds or results (ADR-0017).
 */
export const duplicateEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => duplicateEventSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventRecord> => {
    const org = await getCurrentOrganization(context);
    const { data: source, error: srcError } = await context.supabase
      .from("events")
      .select(EVENT_COLUMNS)
      .eq("id", data.id)
      .single();
    if (srcError) throw new Error(srcError.message);
    const original = source as EventRecord;

    const { data: existing, error: existingError } = await context.supabase
      .from("events")
      .select("name")
      .eq("organization_id", org.id);
    if (existingError) throw new Error(existingError.message);

    const name =
      data.name ??
      duplicateEventName(
        original.name,
        (existing ?? []).map((r) => r.name as string),
      );
    const slug = await pickAvailableEventSlug(
      context.supabase as unknown as MinimalClient,
      slugify(name),
    );

    const { data: created, error: createError } = await context.supabase
      .from("events")
      .insert({
        organization_id: org.id,
        created_by: context.userId,
        name,
        slug,
        description: original.description,
        venue: original.venue,
        venue_address: original.venue_address,
        venue_maps_url: original.venue_maps_url,
        city: original.city,
        country: original.country,
        start_date: original.start_date,
        end_date: original.end_date,
        website: original.website,
        contact_email: original.contact_email,
        status: "draft",
      })
      .select(EVENT_COLUMNS)
      .single();
    if (createError) throw new Error(createError.message);
    const copy = created as EventRecord;

    if (data.include_sections) {
      const { data: sections, error: sectionError } = await context.supabase
        .from("tournaments")
        .select("name, num_rounds, pairing_system, tiebreak_order, venue, start_date, end_date")
        .eq("event_id", data.id);
      if (sectionError) throw new Error(sectionError.message);
      for (const s of (sections ?? []) as Record<string, unknown>[]) {
        const sectionSlug = await pickAvailableSlugForTournament(
          context.supabase as unknown as MinimalClient,
          slugify(`${copy.slug}-${String(s.name)}`),
        );
        const { error: insErr } = await context.supabase.from("tournaments").insert({
          organization_id: org.id,
          owner_id: context.userId,
          event_id: copy.id,
          name: s.name,
          slug: sectionSlug,
          num_rounds: s.num_rounds,
          pairing_system: s.pairing_system,
          tiebreak_order: s.tiebreak_order ?? [],
          venue: s.venue ?? null,
          start_date: s.start_date ?? null,
          end_date: s.end_date ?? null,
        });
        if (insErr) throw new Error(insErr.message);
      }
    }

    return copy;
  });

async function pickAvailableSlugForTournament(
  supabase: MinimalClient,
  base: string,
): Promise<string> {
  const stem = base || "section";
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

export const listEventSections = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventSection[]> => {
    // An Arbiter assigned to the event sees every section it holds right now;
    // an Arbiter with only direct grants sees just those sections.
    const event = await loadEventOrganization(context, data.id);
    const { sectionIds } = await authorizeEventAccess(context, event);
    let sectionQuery = context.supabase
      .from("tournaments")
      .select(`${SECTION_COLUMNS}, tournament_players(count)`)
      .eq("event_id", data.id)
      .order("created_at", { ascending: true });
    if (sectionIds) sectionQuery = sectionQuery.in("id", sectionIds);
    const { data: rows, error } = await sectionQuery;
    if (error) throw new Error(error.message);
    return (rows ?? []).map((row) => {
      const { tournament_players, ...rest } = row as EventSection & {
        tournament_players: { count: number }[] | null;
      };
      return {
        ...(rest as EventSection),
        player_count: tournament_players?.[0]?.count ?? 0,
      };
    });
  });

/** Tournaments in the org that are not yet part of any event. */
export const listAttachableTournaments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ id: string; name: string; slug: string }[]> => {
    const org = await getCurrentOrganization(context);
    const { data, error } = await context.supabase
      .from("tournaments")
      .select("id, name, slug")
      .eq("organization_id", org.id)
      .is("event_id", null)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; name: string; slug: string }[];
  });

export const attachTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => attachTournamentSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: current, error: readError } = await context.supabase
      .from("tournaments")
      .select("event_id")
      .eq("id", data.tournament_id)
      .single();
    if (readError) throw new Error(readError.message);
    const existing = (current as { event_id: string | null }).event_id;
    if (existing && existing !== data.event_id) {
      throw new Error("This tournament already belongs to another event. Detach it first.");
    }
    // Attaching to an already-public event publishes the tournament with it,
    // matching the publish cascade in updateEvent; attaching to a draft event
    // leaves visibility untouched.
    const { data: eventRow, error: eventError } = await context.supabase
      .from("events")
      .select("status")
      .eq("id", data.event_id)
      .single();
    if (eventError) throw new Error(eventError.message);
    const eventIsPublic = (eventRow as { status: string }).status !== "draft";
    const { error } = await context.supabase
      .from("tournaments")
      .update(
        eventIsPublic ? { event_id: data.event_id, is_public: true } : { event_id: data.event_id },
      )
      .eq("id", data.tournament_id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

/** Detaching leaves the tournament fully intact as a standalone tournament. */
export const detachTournament = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => detachTournamentSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("tournaments")
      .update({ event_id: null })
      .eq("id", data.tournament_id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

/**
 * Shared registration. Reuses existing player records: the same player id is
 * enrolled into each selected section, never duplicated.
 */
export const registerPlayersToSections = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventRegistrationSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ enrolled: number; skipped: number }> => {
    const { data: sections, error: sectionError } = await context.supabase
      .from("tournaments")
      .select("id")
      .eq("event_id", data.event_id)
      .in("id", data.tournament_ids);
    if (sectionError) throw new Error(sectionError.message);
    const sectionIds = (sections ?? []).map((s) => (s as { id: string }).id);
    if (sectionIds.length === 0) throw new Error("No matching sections for this event.");

    const { data: existing, error: existingError } = await context.supabase
      .from("tournament_players")
      .select("tournament_id, player_id")
      .in("tournament_id", sectionIds);
    if (existingError) throw new Error(existingError.message);

    const plan = planSharedRegistration(
      sectionIds,
      data.player_ids,
      (existing ?? []) as { tournament_id: string; player_id: string }[],
    );
    if (plan.rows.length > 0) {
      const { error } = await context.supabase.from("tournament_players").upsert(plan.rows, {
        onConflict: "tournament_id,player_id",
        ignoreDuplicates: true,
      });
      if (error) throw new Error(error.message);
    }
    return { enrolled: plan.rows.length, skipped: plan.skipped };
  });

/**
 * Per-section statistics, fetched one section at a time so the event detail
 * page can lazy-load them instead of loading every section up front.
 */
export const getEventSectionStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => ({
    tournament_id: String((data as { tournament_id: string }).tournament_id),
  }))
  .handler(async ({ data, context }): Promise<EventSectionStats> => {
    const supabase = context.supabase;
    const { data: owner, error: ownerErr } = await supabase
      .from("tournaments")
      .select("id, organization_id, event_id")
      .eq("id", data.tournament_id)
      .maybeSingle();
    if (ownerErr) throw new Error(ownerErr.message);
    if (!owner) throw serverError("Not found", 404);
    const ownerRow = owner as { id: string; organization_id: string; event_id: string | null };
    const standing = await resolveStandingInOrganization(context, ownerRow.organization_id);
    const crossOrg = standing.kind === "none" ? await loadCrossOrgAssignments(context, null) : null;
    const allowed = decideSectionRead({
      tournamentId: ownerRow.id,
      standing:
        standing.kind === "orbiter"
          ? { kind: "orbiter", tournamentIds: standing.scope.tournaments.map((t) => t.id) }
          : standing.kind === "staff"
            ? { kind: "staff" }
            : { kind: "none", tournamentIds: crossOrg ? [...crossOrg.tournaments.keys()] : [] },
      globalAdmin: standing.kind === "none" ? await isGlobalAdmin(context) : false,
    });
    if (!allowed) throw serverError("Not found", 404);
    const [{ data: tRow, error: tErr }, { count: playerCount, error: pErr }] = await Promise.all([
      supabase.from("tournaments").select("status").eq("id", data.tournament_id).single(),
      supabase
        .from("tournament_players")
        .select("id", { count: "exact", head: true })
        .eq("tournament_id", data.tournament_id),
    ]);
    if (tErr) throw new Error(tErr.message);
    if (pErr) throw new Error(pErr.message);

    const { data: roundRows, error: rErr } = await supabase
      .from("rounds")
      .select(
        "round_number, pairings(white_player_id, black_player_id, is_bye, results(white_score))",
      )
      .eq("tournament_id", data.tournament_id);
    if (rErr) throw new Error(rErr.message);

    const { data: playerRows, error: nameErr } = await supabase
      .from("tournament_players")
      .select("player_id, player:players(id, name)")
      .eq("tournament_id", data.tournament_id);
    if (nameErr) throw new Error(nameErr.message);

    const names = new Map<string, string>();
    for (const row of (playerRows ?? []) as unknown as {
      player_id: string;
      player: { name: string } | { name: string }[] | null;
    }[]) {
      const p = Array.isArray(row.player) ? row.player[0] : row.player;
      names.set(row.player_id, p?.name ?? "Unknown");
    }

    const board = scoreboardFromPairings(
      (roundRows ?? []) as unknown as Parameters<typeof scoreboardFromPairings>[0],
    );

    return {
      tournament_id: data.tournament_id,
      players: playerCount ?? 0,
      games: board.games,
      status: (tRow as { status: string }).status,
      champion: isTournamentCompleted((tRow as { status: string }).status)
        ? pickChampion(board.scores, names)
        : null,
    };
  });
