// Organization-level Registration workspace read/write path.
//
// This is NOT a second registration system: every row here comes from the
// existing `registration_forms` / `registrations` tables, organization-scoped
// through the same RLS and the same `getCurrentOrganization` helper. The
// workspace only *exposes* registration as a top-level surface; all workflow
// (builder, public form, inbox, payments, check-in, enrollment) stays where it
// already lives.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { getRegistrationTemplate } from "@/lib/registration/templates";
import { formSignupCounts } from "@/lib/registration/eventEntryView";
import { effectiveFormStatus } from "@/lib/registration/availability";
import type { RegistrationFormStatus, RegistrationStatus } from "./registration.types";

export type RegistrationTargetType = "tournament" | "event";

export interface WorkspaceForm {
  id: string;
  name: string;
  status: RegistrationFormStatus;
  /** Effective status: `closed` once the close time passes or the tournament/event ends. */
  display_status: RegistrationFormStatus;
  public_token: string;
  target_type: RegistrationTargetType;
  /** Tournament id or event id, depending on `target_type`. */
  target_id: string;
  target_name: string;
  /** Tournament slug, or event slug for event-level forms. */
  target_slug: string;
  /** Tournaments belonging to the target event (1 for tournament targets). */
  tournament_count: number;
  registrations: number;
  pending: number;
  created_at: string;
}

export interface WorkspaceSubmission {
  id: string;
  form_id: string;
  form_name: string;
  full_name: string;
  email: string | null;
  status: RegistrationStatus;
  submitted_at: string;
  tournament_name: string | null;
  parent_registration_id: string | null;
  registration_number: string | null;
  /** Display-only linked player, including parent-event links. */
  player_id?: string | null;
  avatar_slug?: string | null;
}

interface FormRow {
  id: string;
  name: string;
  status: RegistrationFormStatus;
  public_token: string;
  tournament_id: string | null;
  event_id: string | null;
  closes_at: string | null;
  created_at: string;
}

export const listRegistrationForms = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WorkspaceForm[]> => {
    const org = await getCurrentOrganization(context);

    const { data: formRows, error: formsError } = await context.supabase
      .from("registration_forms")
      .select("id, name, status, public_token, tournament_id, event_id, closes_at, created_at")
      .eq("organization_id", org.id)
      .order("created_at", { ascending: false });
    if (formsError) throw new Error(formsError.message);
    const forms = (formRows ?? []) as FormRow[];
    if (forms.length === 0) return [];

    const tournamentIds = forms
      .map((row) => row.tournament_id)
      .filter((id): id is string => Boolean(id));
    const eventIds = forms.map((row) => row.event_id).filter((id): id is string => Boolean(id));

    // Target names and registration counts are three independent reads once the
    // form rows are known. They used to run one after the other, so the
    // workspace waited on three sequential round trips.
    //
    // Tournaments are read separately from forms on purpose: PostgREST sees more
    // than one relationship path between the two tables, so an embed is ambiguous.
    const [tournamentResult, eventResult, registrationResult] = await Promise.all([
      tournamentIds.length > 0 || eventIds.length > 0
        ? context.supabase
            .from("tournaments")
            .select("id, name, slug, event_id, status")
            .eq("organization_id", org.id)
        : Promise.resolve({ data: [], error: null }),
      eventIds.length > 0
        ? context.supabase.from("events").select("id, name, slug, status").in("id", eventIds)
        : Promise.resolve({ data: [], error: null }),
      context.supabase
        .from("registrations")
        .select("id, form_id, status, parent_registration_id")
        .eq("organization_id", org.id)
        .neq("source", "organizer")
        .is("deleted_at", null),
    ]);
    if (tournamentResult.error) throw new Error(tournamentResult.error.message);
    if (eventResult.error) throw new Error(eventResult.error.message);
    if (registrationResult.error) throw new Error(registrationResult.error.message);

    const tournaments = new Map<string, { name: string; slug: string; status: string }>();
    const eventTournamentCounts = new Map<string, number>();
    for (const row of (tournamentResult.data ?? []) as {
      id: string;
      name: string;
      slug: string;
      event_id: string | null;
      status: string;
    }[]) {
      tournaments.set(row.id, { name: row.name, slug: row.slug, status: row.status });
      if (row.event_id) {
        eventTournamentCounts.set(row.event_id, (eventTournamentCounts.get(row.event_id) ?? 0) + 1);
      }
    }

    const events = new Map<string, { name: string; slug: string; status: string }>();
    for (const row of (eventResult.data ?? []) as {
      id: string;
      name: string;
      slug: string;
      status: string;
    }[]) {
      events.set(row.id, { name: row.name, slug: row.slug, status: row.status });
    }

    const regRows = registrationResult.data;
    // One submission = one sign-up: event entries roll up into their parent.
    const counts = formSignupCounts(
      (regRows ?? []) as {
        id: string;
        form_id: string;
        status: RegistrationStatus;
        parent_registration_id: string | null;
      }[],
    );

    return forms.map((row) => {
      const isEvent = !row.tournament_id && Boolean(row.event_id);
      const target = isEvent ? events.get(row.event_id!) : tournaments.get(row.tournament_id!);
      const count = counts.get(row.id) ?? { total: 0, pending: 0 };
      return {
        id: row.id,
        name: row.name,
        status: row.status,
        display_status: effectiveFormStatus({
          formStatus: row.status,
          closesAt: row.closes_at,
          tournamentStatus: isEvent ? null : (target?.status ?? null),
          eventStatus: isEvent ? (target?.status ?? null) : null,
        }),
        public_token: row.public_token,
        target_type: isEvent ? "event" : "tournament",
        target_id: (isEvent ? row.event_id : row.tournament_id) ?? "",
        target_name: target?.name ?? (isEvent ? "Event" : "Tournament"),
        target_slug: target?.slug ?? "",
        tournament_count: isEvent ? (eventTournamentCounts.get(row.event_id!) ?? 0) : 1,
        registrations: count.total,
        pending: count.pending,
        created_at: row.created_at,
      } satisfies WorkspaceForm;
    });
  });

export const listWorkspaceSubmissions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WorkspaceSubmission[]> => {
    const org = await getCurrentOrganization(context);

    const { data: rows, error } = await context.supabase
      .from("registrations")
      .select(
        "id, form_id, full_name, email, status, submitted_at, tournament_id, event_id, player_id, parent_registration_id, registration_number",
      )
      .eq("organization_id", org.id)
      .neq("source", "organizer")
      .is("deleted_at", null)
      .order("submitted_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    const registrations = (rows ?? []) as {
      id: string;
      form_id: string;
      full_name: string;
      email: string | null;
      status: RegistrationStatus;
      submitted_at: string;
      tournament_id: string | null;
      event_id: string | null;
      player_id: string | null;
      parent_registration_id: string | null;
      registration_number: string | null;
    }[];
    if (registrations.length === 0) return [];

    // Form names and tournament names are independent label lookups.
    const [{ data: formRows, error: formError }, { data: tRows, error: tError }] =
      await Promise.all([
        context.supabase
          .from("registration_forms")
          .select("id, name")
          .eq("organization_id", org.id),
        context.supabase
          .from("tournaments")
          .select("id, name, event_id")
          .eq("organization_id", org.id),
      ]);
    if (formError) throw new Error(formError.message);
    if (tError) throw new Error(tError.message);
    const formNames = new Map(
      ((formRows ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name]),
    );
    const tournamentList = (tRows ?? []) as { id: string; name: string; event_id: string | null }[];
    const tournamentNames = new Map(tournamentList.map((row) => [row.id, row.name]));
    const tournamentEvent = new Map(tournamentList.map((row) => [row.id, row.event_id]));

    // Players an organizer later placed into a tournament (from Players) stay
    // linked to their registration via player_id; resolve that live placement
    // so Entries mirrors the event's tournament assignments. Read-only.
    const byId = new Map(registrations.map((row) => [row.id, row]));
    const playerOf = (row: (typeof registrations)[number]) =>
      row.player_id ??
      (row.parent_registration_id
        ? (byId.get(row.parent_registration_id)?.player_id ?? null)
        : null);
    const playerIds = [
      ...new Set(
        registrations.flatMap((row) => {
          const id = playerOf(row);
          return id ? [id] : [];
        }),
      ),
    ];
    const avatarSlugs = new Map<string, string | null>();
    if (playerIds.length > 0) {
      const { data: players, error: playersError } = await context.supabase
        .from("players")
        .select("id, avatar_slug")
        .eq("organization_id", org.id)
        .in("id", playerIds);
      if (playersError) throw new Error(playersError.message);
      for (const player of players ?? []) avatarSlugs.set(player.id, player.avatar_slug);
    }
    const unplacedPlayerIds = [
      ...new Set(
        registrations.flatMap((row) => {
          const pid = row.tournament_id ? null : playerOf(row);
          return pid ? [pid] : [];
        }),
      ),
    ];
    const placements = new Map<string, string[]>();
    if (unplacedPlayerIds.length > 0) {
      const { data: tpRows, error: tpError } = await context.supabase
        .from("tournament_players")
        .select("player_id, tournament_id")
        .in("player_id", unplacedPlayerIds);
      if (tpError) throw new Error(tpError.message);
      for (const tp of (tpRows ?? []) as { player_id: string; tournament_id: string }[]) {
        const list = placements.get(tp.player_id) ?? [];
        list.push(tp.tournament_id);
        placements.set(tp.player_id, list);
      }
    }
    const resolveTournamentId = (row: (typeof registrations)[number]): string | null => {
      if (row.tournament_id) return row.tournament_id;
      const pid = playerOf(row);
      if (!pid) return null;
      const eventId =
        row.event_id ??
        (row.parent_registration_id
          ? (byId.get(row.parent_registration_id)?.event_id ?? null)
          : null);
      const candidates = (placements.get(pid) ?? []).filter(
        (tid) => tournamentNames.has(tid) && (!eventId || tournamentEvent.get(tid) === eventId),
      );
      return candidates[0] ?? null;
    };

    return registrations.map((row) => ({
      id: row.id,
      form_id: row.form_id,
      form_name: formNames.get(row.form_id) ?? "Registration form",
      full_name: row.full_name,
      email: row.email,
      status: row.status,
      submitted_at: row.submitted_at,
      tournament_name: (() => {
        const tid = resolveTournamentId(row);
        return tid ? (tournamentNames.get(tid) ?? null) : null;
      })(),
      parent_registration_id: row.parent_registration_id ?? null,
      registration_number: row.registration_number ?? null,
      player_id: playerOf(row),
      avatar_slug: avatarSlugs.get(playerOf(row) ?? "") ?? null,
    }));
  });

export interface WorkspaceTargets {
  /** Standalone tournaments (no parent event). */
  tournaments: { id: string; name: string; slug: string; has_form: boolean }[];
  events: {
    id: string;
    name: string;
    tournament_count: number;
    has_form: boolean;
    /** Tournaments inside the event, so fee setup can target each one. */
    tournaments: { id: string; name: string }[];
  }[];
}

export const listRegistrationTargets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WorkspaceTargets> => {
    const org = await getCurrentOrganization(context);

    // Existing forms, tournaments and events are three independent reads: none
    // of them needs a result from the others, so they run together.
    const [
      { data: formRows, error: formsError },
      { data: tRows, error: tError },
      { data: eRows, error: eError },
    ] = await Promise.all([
      context.supabase
        .from("registration_forms")
        .select("tournament_id, event_id")
        .eq("organization_id", org.id),
      context.supabase
        .from("tournaments")
        .select("id, name, slug, event_id")
        .eq("organization_id", org.id)
        .order("created_at", { ascending: false }),
      context.supabase
        .from("events")
        .select("id, name, status")
        .eq("organization_id", org.id)
        .neq("status", "archived")
        .order("created_at", { ascending: false }),
    ]);
    if (formsError) throw new Error(formsError.message);
    if (tError) throw new Error(tError.message);
    if (eError) throw new Error(eError.message);

    const usedTournaments = new Set(
      ((formRows ?? []) as { tournament_id: string | null }[])
        .map((row) => row.tournament_id)
        .filter((id): id is string => Boolean(id)),
    );
    const usedEvents = new Set(
      ((formRows ?? []) as { event_id: string | null }[])
        .map((row) => row.event_id)
        .filter((id): id is string => Boolean(id)),
    );

    const tournamentRows = (tRows ?? []) as {
      id: string;
      name: string;
      slug: string;
      event_id: string | null;
    }[];

    const eventCounts = new Map<string, number>();
    for (const row of tournamentRows) {
      if (row.event_id) eventCounts.set(row.event_id, (eventCounts.get(row.event_id) ?? 0) + 1);
    }

    return {
      tournaments: tournamentRows
        .filter((row) => !row.event_id)
        .map((row) => ({
          id: row.id,
          name: row.name,
          slug: row.slug,
          has_form: usedTournaments.has(row.id),
        })),
      events: ((eRows ?? []) as { id: string; name: string }[]).map((row) => ({
        id: row.id,
        name: row.name,
        tournament_count: eventCounts.get(row.id) ?? 0,
        has_form: usedEvents.has(row.id),
        tournaments: tournamentRows
          .filter((tournament) => tournament.event_id === row.id)
          .map((tournament) => ({ id: tournament.id, name: tournament.name })),
      })),
    };
  });

const createFormSchema = z.object({
  target_type: z.enum(["tournament", "event"]),
  target_id: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  /** Optional starting template; its fields and settings seed the new form. */
  template_id: z.string().min(1).max(64).nullable().default(null),
});

export const createRegistrationForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => createFormSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ form_id: string }> => {
    const org = await getCurrentOrganization(context);

    // Organization ownership is verified before the insert so a form can never
    // point at another academy's tournament or event.
    const table = data.target_type === "tournament" ? "tournaments" : "events";
    const { data: target, error: targetError } = await context.supabase
      .from(table)
      .select("id")
      .eq("id", data.target_id)
      .eq("organization_id", org.id)
      .maybeSingle();
    if (targetError) throw new Error(targetError.message);
    if (!target) throw new Error("That tournament or event could not be found.");

    const template = data.template_id ? getRegistrationTemplate(data.template_id) : null;

    const { data: row, error } = await context.supabase
      .from("registration_forms")
      .insert({
        ...(template
          ? {
              waitlist_enabled: template.settings.waitlistEnabled,
              approval_mode: template.settings.approvalMode,
              duplicate_policy: template.settings.duplicatePolicy,
            }
          : {}),
        organization_id: org.id,
        name: data.name,
        status: "draft",
        created_by: context.userId,
        tournament_id: data.target_type === "tournament" ? data.target_id : null,
        event_id: data.target_type === "event" ? data.target_id : null,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    const formId = (row as { id: string }).id;

    // A template is a starting point only: its fields are written once, through
    // the same `registration_form_fields` table the builder edits afterwards.
    if (template) {
      const fieldRows = template.fields.map((field, index) => ({
        form_id: formId,
        field_key: field.key,
        label: field.label,
        help_text: field.helpText ?? null,
        field_type: field.type,
        is_required: field.required,
        is_system: field.system ?? false,
        position: index,
        config: (field.config ?? {}) as Record<string, unknown>,
      }));
      if (fieldRows.length > 0) {
        const { error: fieldsError } = await context.supabase
          .from("registration_form_fields")
          .insert(fieldRows);
        if (fieldsError) throw new Error(fieldsError.message);
      }
    }

    if (data.target_type === "tournament") {
      const { error: linkError } = await context.supabase
        .from("tournaments")
        .update({ registration_form_id: formId })
        .eq("id", data.target_id);
      if (linkError) throw new Error(linkError.message);
    }

    return { form_id: formId };
  });

/**
 * Notification deep-linking: which registration form does a registration row
 * belong to? Organization-scoped through the same RLS as every other read.
 * Child (per-tournament) rows resolve through their parent registration.
 */
export const resolveRegistrationReviewTarget = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ registrationId: z.string().uuid() }).parse(data))
  .handler(
    async ({ context, data }): Promise<{ form_id: string; registration_id: string } | null> => {
      const org = await getCurrentOrganization(context);

      const { data: row, error } = await context.supabase
        .from("registrations")
        .select("id, form_id, parent_registration_id, organization_id")
        .eq("id", data.registrationId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!row) return null;

      const registration = row as {
        id: string;
        form_id: string | null;
        parent_registration_id: string | null;
        organization_id: string | null;
      };
      if (registration.organization_id && registration.organization_id !== org.id) return null;

      if (registration.form_id) {
        return { form_id: registration.form_id, registration_id: registration.id };
      }

      if (registration.parent_registration_id) {
        const { data: parent, error: parentError } = await context.supabase
          .from("registrations")
          .select("id, form_id")
          .eq("id", registration.parent_registration_id)
          .maybeSingle();
        if (parentError) throw new Error(parentError.message);
        const parentRow = parent as { id: string; form_id: string | null } | null;
        if (parentRow?.form_id) {
          return { form_id: parentRow.form_id, registration_id: parentRow.id };
        }
      }

      return null;
    },
  );
