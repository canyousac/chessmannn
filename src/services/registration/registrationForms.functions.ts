// Phase 2.3 — organizer registration form persistence (ADR-0027 §6).
//
// The engine in `src/lib/registration` is the single source of truth for field
// validity: `publishRegistrationForm` compiles the exact same schema the public
// form and future write path will use, and refuses to publish anything the
// compiler rejects.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { syncTournamentLifecycle } from "@/services/tournament/lifecycle.server";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { assertPermanentDeleteConfirmed } from "@/lib/tournaments/delete-guards";
import type { DeletionImpact } from "@/lib/deletion/permanent-delete";
import { registrationFormDeletionImpact } from "@/services/deletion/deletion-impact";
import { deleteRegistrationsOfForms } from "@/services/deletion/cascade";
import { assertAcademyAdmin } from "@/services/academy/academy.functions";
import {
  fromDescriptors,
  validateBuilderForm,
  type BuilderField,
} from "@/lib/registration/builder";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import { withMandatoryEmail } from "@/lib/registration/mandatoryEmail";
import { RegistrationConfigError } from "@/lib/registration/fieldTypes";
import {
  assertWindowOrder,
  formIdSchema,
  formPermanentDeleteSchema,
  formTargetSchema,
  publishFormSchema,
  saveFormSchema,
  tournamentIdSchema,
  validateCouponConfiguration,
} from "./registrationForms.schema";
import {
  normalizeTournamentSelection,
  type TournamentSelectionConfig,
} from "@/lib/registration/tournamentSelection";
import type {
  RegistrationFormFieldRow,
  RegistrationFormRow,
  RegistrationJson,
  RegistrationRow,
} from "./registration.types";

const FORM_COLUMNS =
  "id, organization_id, tournament_id, event_id, name, description, status, version, opens_at, closes_at, capacity, waitlist_enabled, approval_mode, duplicate_policy, confirmation_message, coupon_enabled, coupon_code, coupon_discount, payment_entry_fee, tournament_selection, public_token, created_by, created_at, updated_at";

const FIELD_COLUMNS =
  "id, form_id, field_key, label, help_text, field_type, is_required, is_system, position, config, created_at, updated_at";

export interface RegistrationFormBundle {
  form: RegistrationFormRow | null;
  fields: RegistrationFormFieldRow[];
  coupon_entry_fee: number;
}

type SaveInput = {
  form_id?: string | undefined;
  tournament_id?: string | undefined;
  event_id?: string | undefined;
  tournament_selection?: TournamentSelectionConfig | undefined;
  settings: ReturnType<typeof saveFormSchema.parse>["settings"];
  fields: ReturnType<typeof saveFormSchema.parse>["fields"];
};

/** Field rows → builder fields, so both save paths validate identical shapes. */
export function bundleToBuilderFields(
  fields: readonly RegistrationFormFieldRow[],
): readonly BuilderField[] {
  return fromDescriptors(
    withMandatoryEmail(
      fields.map((row) => ({
        key: row.field_key,
        label: row.label,
        type: row.field_type,
        required: row.is_required,
        system: row.is_system,
        helpText: row.help_text,
        position: row.position,
        config: row.config as never,
      })),
    ),
  );
}

function toBuilderFields(input: SaveInput["fields"]): readonly BuilderField[] {
  return fromDescriptors(
    input.map((field, index) => ({
      key: field.key,
      label: field.label,
      type: field.type,
      required: field.required,
      system: field.system,
      helpText: field.helpText,
      position: index,
      config: field.config as never,
    })),
  );
}

/** A form is addressed by its target: one tournament, or one event. */
export interface FormTarget {
  /** When present the exact form is loaded, never "the target's first form". */
  form_id?: string | undefined;
  tournament_id?: string | undefined;
  event_id?: string | undefined;
}

async function loadForm(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  target: FormTarget,
): Promise<RegistrationFormRow | null> {
  const column = target.form_id ? "id" : target.event_id ? "event_id" : "tournament_id";
  const value = target.form_id ?? target.event_id ?? target.tournament_id!;
  const { data, error } = await supabase
    .from("registration_forms")
    .select(FORM_COLUMNS)
    .eq(column, value)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as RegistrationFormRow | null) ?? null;
}

async function loadFields(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  formId: string,
): Promise<RegistrationFormFieldRow[]> {
  const { data, error } = await supabase
    .from("registration_form_fields")
    .select(FIELD_COLUMNS)
    .eq("form_id", formId)
    .order("position", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as RegistrationFormFieldRow[];
}

async function resolveCouponEntryFee(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  target: FormTarget,
  form: RegistrationFormRow | null,
): Promise<number> {
  if (target.tournament_id) {
    const { data, error } = await supabase
      .from("tournament_payment_settings")
      .select("entry_fee")
      .eq("tournament_id", target.tournament_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Number(data?.entry_fee ?? 0);
  }

  if (!target.event_id) return 0;
  const eventFee = Number(form?.payment_entry_fee ?? 0);
  if (eventFee > 0) return eventFee;

  const { data: tournamentRows, error: tournamentsError } = await supabase
    .from("tournaments")
    .select("id")
    .eq("event_id", target.event_id);
  if (tournamentsError) throw new Error(tournamentsError.message);
  const tournamentIds = (tournamentRows ?? []).map((row) => row.id);
  if (tournamentIds.length === 0) return 0;

  const { data: feeRows, error: feesError } = await supabase
    .from("tournament_payment_settings")
    .select("tournament_id, entry_fee")
    .in("tournament_id", tournamentIds);
  if (feesError) throw new Error(feesError.message);
  const fees = new Map((feeRows ?? []).map((row) => [row.tournament_id, Number(row.entry_fee)]));
  return Math.min(...tournamentIds.map((id) => fees.get(id) ?? 0));
}

export const getRegistrationForm = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => formTargetSchema.parse(data))
  .handler(async ({ data, context }): Promise<RegistrationFormBundle> => {
    const form = await loadForm(context.supabase, data);
    if (!form) return { form: null, fields: [], coupon_entry_fee: 0 };
    const formTarget: FormTarget = form.tournament_id
      ? { form_id: form.id, tournament_id: form.tournament_id }
      : { form_id: form.id, event_id: form.event_id ?? undefined };
    const coupon_entry_fee = await resolveCouponEntryFee(context.supabase, formTarget, form);
    return { form, fields: await loadFields(context.supabase, form.id), coupon_entry_fee };
  });

/** Writes settings + fields. `publish` compiles the form and rejects failures. */
async function persist(
  context: { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string },
  input: SaveInput,
  mode: "draft" | "publish",
): Promise<RegistrationFormBundle> {
  assertWindowOrder(input.settings);
  const builderFields = toBuilderFields(input.fields);

  if (mode === "publish") {
    const validation = validateBuilderForm(builderFields);
    if (!validation.ok) {
      throw new Error(
        `Form cannot be published:\n${validation.issues.map((issue) => `• ${issue.message}`).join("\n")}`,
      );
    }
  } else {
    // Draft saves still reject configs the engine could never load back.
    for (const field of builderFields) {
      try {
        normalizeFields([
          {
            key: field.key,
            label: field.label,
            type: field.type,
            required: field.required,
            system: field.system,
            helpText: field.helpText,
            position: 0,
            config: field.config,
          },
        ]);
      } catch (error) {
        if (error instanceof RegistrationConfigError) throw new Error(error.message);
        throw error;
      }
    }
  }

  const org = await getCurrentOrganization(context);
  const existing = await loadForm(context.supabase, input);
  const settings = input.settings;
  if (settings.coupon_enabled) {
    const couponError = validateCouponConfiguration(
      {
        coupon_enabled: settings.coupon_enabled,
        coupon_code: settings.coupon_code,
        coupon_discount: settings.coupon_discount,
      },
      await resolveCouponEntryFee(context.supabase, input, existing),
    );
    if (couponError) throw new Error(couponError);
  }

  // Event forms carry the participant selection rules; tournament forms never do.
  const selection =
    input.event_id && input.tournament_selection
      ? { tournament_selection: normalizeTournamentSelection(input.tournament_selection) }
      : {};

  const patch = {
    name: settings.name,
    description: settings.description,
    opens_at: settings.opens_at,
    closes_at: settings.closes_at,
    capacity: settings.capacity,
    waitlist_enabled: settings.waitlist_enabled,
    approval_mode: settings.approval_mode,
    duplicate_policy: settings.duplicate_policy,
    confirmation_message: settings.confirmation_message,
    coupon_enabled: settings.coupon_enabled,
    coupon_code: settings.coupon_enabled ? settings.coupon_code : null,
    coupon_discount: settings.coupon_enabled ? settings.coupon_discount : null,
  };

  let form: RegistrationFormRow;
  if (existing) {
    const nextVersion =
      mode === "publish" && existing.status === "published"
        ? existing.version + 1
        : existing.version;
    const { data: row, error } = await context.supabase
      .from("registration_forms")
      .update({
        ...patch,
        ...selection,
        status:
          mode === "publish"
            ? "published"
            : existing.status === "draft"
              ? "draft"
              : existing.status,
        version: nextVersion,
      })
      .eq("id", existing.id)
      .select(FORM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    form = row as RegistrationFormRow;
  } else {
    const { data: row, error } = await context.supabase
      .from("registration_forms")
      .insert({
        ...patch,
        ...selection,
        organization_id: org.id,
        tournament_id: input.tournament_id ?? null,
        event_id: input.event_id ?? null,
        status: mode === "publish" ? "published" : "draft",
        created_by: context.userId,
      })
      .select(FORM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    form = row as RegistrationFormRow;
  }

  // Fields are replaced wholesale: ordering is positional and a partial diff
  // would need a transaction the Data API does not expose.
  const { error: deleteError } = await context.supabase
    .from("registration_form_fields")
    .delete()
    .eq("form_id", form.id);
  if (deleteError) throw new Error(deleteError.message);

  if (builderFields.length > 0) {
    const rows = builderFields.map((field, index) => ({
      form_id: form.id,
      field_key: field.key,
      label: field.label,
      help_text: field.helpText,
      field_type: field.type,
      is_required: field.required,
      is_system: field.system,
      position: index,
      config: field.config as unknown as Record<string, RegistrationJson>,
    }));
    const { error: insertError } = await context.supabase
      .from("registration_form_fields")
      .insert(rows);
    if (insertError) throw new Error(insertError.message);
  }

  // Only a standalone tournament points back at its form; an event form covers
  // several tournaments and must not claim any single one of them.
  if (input.tournament_id) {
    const { error: linkError } = await context.supabase
      .from("tournaments")
      .update({ registration_form_id: form.id })
      .eq("id", input.tournament_id);
    if (linkError) throw new Error(linkError.message);
  }

  // A published form can move a genuinely pre-round DRAFT tournament into the
  // registration phase, and nothing else. Running / finished / archived
  // tournaments are untouched, and closing a form never moves anything back.
  if (input.tournament_id && mode === "publish") {
    await syncTournamentLifecycle(context.supabase, input.tournament_id);
  }

  // A published event-level form is a public, possibly paid, registration
  // page. If the event itself is still a draft, anonymous reads cannot see it
  // or its tournaments, so the public page would silently hide the tournament
  // selection and the event submit path would reject every entry. Publishing
  // the form therefore advances a draft event to published — and nothing else:
  // running / completed / archived events are untouched.
  if (input.event_id && mode === "publish") {
    const { error: eventError } = await context.supabase
      .from("events")
      .update({ status: "published" })
      .eq("id", input.event_id)
      .eq("status", "draft");
    if (eventError) {
      console.warn("event publish on form publish skipped:", eventError.message);
    }
  }

  return {
    form,
    fields: await loadFields(context.supabase, form.id),
    coupon_entry_fee: await resolveCouponEntryFee(context.supabase, input, form),
  };
}

export const saveRegistrationForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveFormSchema.parse(data))
  .handler(({ data, context }) => persist(context, data, "draft"));

export const publishRegistrationForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => publishFormSchema.parse(data))
  .handler(({ data, context }) => persist(context, data, "publish"));

export const closeRegistrationForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => formIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<RegistrationFormRow> => {
    const { data: row, error } = await context.supabase
      .from("registration_forms")
      .update({ status: "closed" })
      .eq("id", data.form_id)
      .select(FORM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row as RegistrationFormRow;
  });

export const reopenRegistrationForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => formIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<RegistrationFormRow> => {
    const { data: row, error } = await context.supabase
      .from("registration_forms")
      .update({ status: "published" })
      .eq("id", data.form_id)
      .select(FORM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row as RegistrationFormRow;
  });

/**
 * Real dependency counts for the permanent-delete confirmation of a form: its
 * submissions and their payment records. Read-only.
 */
export const getRegistrationFormDeletionImpact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => formIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<DeletionImpact> => {
    const org = await getCurrentOrganization(context);
    const { error: readError } = await context.supabase
      .from("registration_forms")
      .select("id")
      .eq("id", data.form_id)
      .eq("organization_id", org.id)
      .single();
    if (readError) throw new Error(readError.message);
    return registrationFormDeletionImpact(context.supabase, data.form_id);
  });

/**
 * Permanent, cascading delete of a registration form.
 *
 * Removed: the form, its submissions and the payment records attached to those
 * submissions (`registrations.form_id` is `ON DELETE RESTRICT`, so submissions
 * are deleted first, and payments cascade from them).
 *
 * Never removed: the parent tournament or event, and never global players.
 *
 * Gated on an active academy admin/owner, organization ownership of the form,
 * and the typed DELETE confirmation.
 */
export const deleteRegistrationForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => formPermanentDeleteSchema.parse(data))
  .handler(async ({ data, context }) => {
    assertPermanentDeleteConfirmed(data.confirmation);
    await assertAcademyAdmin(context);
    const org = await getCurrentOrganization(context);
    const { error: readError } = await context.supabase
      .from("registration_forms")
      .select("id")
      .eq("id", data.form_id)
      .eq("organization_id", org.id)
      .single();
    if (readError) throw new Error(readError.message);

    await deleteRegistrationsOfForms(context.supabase, [data.form_id]);

    const { error } = await context.supabase
      .from("registration_forms")
      .delete()
      .eq("id", data.form_id)
      .eq("organization_id", org.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export interface RegistrationSummary {
  id: string;
  full_name: string;
  email: string | null;
  status: RegistrationRow["status"];
  sequence: number;
  submitted_at: string;
}

export const listRegistrations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<RegistrationSummary[]> => {
    const { data: rows, error } = await context.supabase
      .from("registrations")
      .select("id, full_name, email, status, sequence, submitted_at")
      .eq("tournament_id", data.tournament_id)
      .neq("source", "organizer")
      .is("deleted_at", null)
      .order("sequence", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []) as RegistrationSummary[];
  });
