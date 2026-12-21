// Organizer feedback form persistence.
//
// Mirrors the registration-forms conventions: every read and write goes
// through the caller's RLS-scoped client, so organization membership (the
// is_org_member policies from migration 20261020000100) is the authorization
// gate — there are no hidden UI-only buttons. There are no drafts or
// versions: saving updates the live form participants see.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { assertAcademyAdmin } from "@/services/academy/academy.functions";
import { assertPermanentDeleteConfirmed } from "@/lib/tournaments/delete-guards";
import {
  validateFeedbackFields,
  type FeedbackDisplayOptions,
  type FeedbackField,
} from "@/lib/feedback/fields";
import {
  deleteFeedbackFormSchema,
  feedbackFormIdSchema,
  feedbackFormTargetSchema,
  listFeedbackResponsesSchema,
  saveFeedbackFormSchema,
} from "./feedbackForms.schema";

const FORM_COLUMNS =
  "id, organization_id, event_id, tournament_id, title, description, thank_you_message, is_anonymous, status, public_token, created_by, created_at, updated_at";

const FIELD_COLUMNS =
  "id, form_id, field_key, label, help_text, field_type, is_required, position, config, created_at, updated_at";

export interface FeedbackFormRow {
  id: string;
  organization_id: string;
  event_id: string | null;
  tournament_id: string | null;
  title: string;
  description: string | null;
  thank_you_message: string | null;
  is_anonymous: boolean;
  status: "published" | "closed";
  public_token: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeedbackFieldRow {
  id: string;
  form_id: string;
  field_key: string;
  label: string;
  help_text: string | null;
  field_type: FeedbackField["type"];
  is_required: boolean;
  position: number;
  config: FeedbackField["config"];
  created_at: string;
  updated_at: string;
}

export interface FeedbackFormBundle {
  form: FeedbackFormRow | null;
  /** Null until migration 20261021000000 adds the display_options column. */
  displayOptions?: Partial<FeedbackDisplayOptions> | null;
  fields: FeedbackFieldRow[];
}

type Supabase = import("@supabase/supabase-js").SupabaseClient;

async function loadForm(
  supabase: Supabase,
  target: { event_id?: string | undefined; tournament_id?: string | undefined },
): Promise<FeedbackFormRow | null> {
  const column = target.event_id ? "event_id" : "tournament_id";
  const value = target.event_id ?? target.tournament_id!;
  const { data, error } = await supabase
    .from("feedback_forms")
    .select(FORM_COLUMNS)
    .eq(column, value)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as FeedbackFormRow | null) ?? null;
}

async function loadFields(supabase: Supabase, formId: string): Promise<FeedbackFieldRow[]> {
  const { data, error } = await supabase
    .from("feedback_form_fields")
    .select(FIELD_COLUMNS)
    .eq("form_id", formId)
    .order("position", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as FeedbackFieldRow[];
}

export const getFeedbackForm = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => feedbackFormTargetSchema.parse(data))
  .handler(async ({ data, context }): Promise<FeedbackFormBundle> => {
    const form = await loadForm(context.supabase, data);
    if (!form) return { form: null, fields: [] };
    return {
      form,
      fields: await loadFields(context.supabase, form.id),
      displayOptions: await loadDisplayOptions(context.supabase, form.id),
    };
  });

/** display_options is additive (migration 20261021000000); tolerate its absence. */
function isMissingDisplayColumn(error: { message?: string; code?: string } | null): boolean {
  return Boolean(error && /display_options/.test(error.message ?? ""));
}

async function loadDisplayOptions(
  supabase: Supabase,
  formId: string,
): Promise<Partial<FeedbackDisplayOptions> | null> {
  const { data, error } = await supabase
    .from("feedback_forms")
    .select("display_options")
    .eq("id", formId)
    .maybeSingle();
  if (error) return null;
  return (
    (data as { display_options?: Partial<FeedbackDisplayOptions> | null } | null)
      ?.display_options ?? null
  );
}

async function writeDisplayOptions(
  supabase: Supabase,
  table: "feedback_forms",
  id: string,
  options: unknown,
): Promise<void> {
  if (options === undefined) return;
  const { error } = await supabase.from(table).update({ display_options: options }).eq("id", id);
  if (error && !isMissingDisplayColumn(error)) throw new Error(error.message);
}

type SaveInput = ReturnType<typeof saveFeedbackFormSchema.parse>;

/** Writes settings + fields to the live form (no drafts, no versions). */
async function persist(
  context: { supabase: Supabase; userId: string },
  input: SaveInput,
): Promise<FeedbackFormBundle> {
  const problems = validateFeedbackFields(input.fields);
  if (problems.length > 0) {
    throw new Error(`Form cannot be saved:\n${problems.map((p) => `• ${p}`).join("\n")}`);
  }

  // Event sections share the event's single feedback form; only standalone
  // tournaments own a tournament-level form.
  if (input.tournament_id) {
    const { data: t } = await context.supabase
      .from("tournaments")
      .select("event_id")
      .eq("id", input.tournament_id)
      .maybeSingle();
    if (t?.event_id) {
      throw new Error(
        "This tournament is part of an event. Edit the event's feedback form instead.",
      );
    }
  }

  const org = await getCurrentOrganization(context);
  const existing = await loadForm(context.supabase, input);
  const settings = input.settings;

  const patch = {
    title: settings.title,
    description: settings.description ?? null,
    thank_you_message: settings.thankYouMessage ?? null,
    is_anonymous: true,
  };

  let form: FeedbackFormRow;
  if (existing) {
    const { data: row, error } = await context.supabase
      .from("feedback_forms")
      .update(patch)
      .eq("id", existing.id)
      .select(FORM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    form = row as FeedbackFormRow;
  } else {
    const { data: row, error } = await context.supabase
      .from("feedback_forms")
      .insert({
        ...patch,
        organization_id: org.id,
        event_id: input.event_id ?? null,
        tournament_id: input.tournament_id ?? null,
        status: "published",
        created_by: context.userId,
      })
      .select(FORM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    form = row as FeedbackFormRow;
  }

  // Fields are replaced wholesale (same trade-off as registration forms).
  const { error: deleteError } = await context.supabase
    .from("feedback_form_fields")
    .delete()
    .eq("form_id", form.id);
  if (deleteError) throw new Error(deleteError.message);

  if (input.fields.length > 0) {
    const rows = input.fields.map((field, index) => ({
      form_id: form.id,
      field_key: field.key,
      label: field.label,
      help_text: field.helpText ?? null,
      field_type: field.type,
      is_required: field.required,
      position: index,
      config: field.config,
    }));
    const { error: insertError } = await context.supabase.from("feedback_form_fields").insert(rows);
    if (insertError) throw new Error(insertError.message);
  }

  await writeDisplayOptions(context.supabase, "feedback_forms", form.id, input.displayOptions);

  return {
    form,
    fields: await loadFields(context.supabase, form.id),
    displayOptions: await loadDisplayOptions(context.supabase, form.id),
  };
}

export const saveFeedbackForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveFeedbackFormSchema.parse(data))
  .handler(({ data, context }) => persist(context, data));

export const closeFeedbackForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => feedbackFormIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<FeedbackFormRow> => {
    const { data: row, error } = await context.supabase
      .from("feedback_forms")
      .update({ status: "closed" })
      .eq("id", data.form_id)
      .select(FORM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row as FeedbackFormRow;
  });

export const reopenFeedbackForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => feedbackFormIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<FeedbackFormRow> => {
    const { data: row, error } = await context.supabase
      .from("feedback_forms")
      .update({ status: "published" })
      .eq("id", data.form_id)
      .select(FORM_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return row as FeedbackFormRow;
  });

/**
 * Permanent delete of a feedback form, its submissions and answers
 * (all cascade from the form row). Gated on an academy admin/owner and the
 * typed DELETE confirmation; never touches the parent event or tournament.
 */
export const deleteFeedbackForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => deleteFeedbackFormSchema.parse(data))
  .handler(async ({ data, context }) => {
    assertPermanentDeleteConfirmed(data.confirmation);
    await assertAcademyAdmin(context);
    const org = await getCurrentOrganization(context);
    const { error } = await context.supabase
      .from("feedback_forms")
      .delete()
      .eq("id", data.form_id)
      .eq("organization_id", org.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

/** Serializable answer value stored per field (jsonb in the database). */
export type FeedbackAnswerValue = string | number | boolean | string[] | null;

export interface FeedbackResponseRow {
  id: string;
  respondent_user_id: string | null;
  submitted_at: string;
  answers: { field_key: string; value: FeedbackAnswerValue }[];
}

/**
 * Organizer response feed: submissions with their answers. Anonymous
 * submissions carry no user id by construction; identified ones expose only
 * the user id, never a player-record guess.
 */
export const listFeedbackResponses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => listFeedbackResponsesSchema.parse(data))
  .handler(async ({ data, context }): Promise<FeedbackResponseRow[]> => {
    const { data: rows, error } = await context.supabase
      .from("feedback_submissions")
      .select("id, respondent_user_id, submitted_at, feedback_submission_answers(field_key, value)")
      .eq("form_id", data.form_id)
      .order("submitted_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (rows ?? []).map((row) => {
      const { feedback_submission_answers, ...rest } = row as unknown as FeedbackResponseRow & {
        feedback_submission_answers: { field_key: string; value: FeedbackAnswerValue }[] | null;
      };
      return { ...rest, answers: feedback_submission_answers ?? [] };
    });
  });
