// Registrant self-service: read and correct the details they submitted, from
// the "Complete your payment" screen, before any payment is settled.
//
// The registration's unguessable public token is the only credential. The
// server re-checks the edit rule on every write, validates answers with the
// same compiler as the public form, and records an audit event.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { normalizeFields, type NormalizedField } from "@/lib/registration/fieldRegistry";
import { withMandatoryEmail } from "@/lib/registration/mandatoryEmail";
import { canEditParticipantDetails } from "@/lib/registration/participantEdit";
import { projectRegistration } from "@/lib/registration/submission";
import { validateRegistrationAnswers } from "@/lib/registration/validation";
import { isPhotoField } from "@/lib/registration/photo";
import type { RegistrationFormFieldRow, RegistrationJson } from "./registration.types";

const tokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(16)
    .max(64)
    .regex(/^[a-f0-9-]+$/i),
});
const updateSchema = tokenSchema.extend({
  answers: z.record(z.string(), z.unknown()),
});

export interface PublicParticipantDetails {
  fields: readonly NormalizedField[];
  answers: Record<string, RegistrationJson>;
  editable: boolean;
}

interface Loaded {
  id: string;
  organization_id: string;
  status: string;
  answers: Record<string, RegistrationJson>;
  fields: readonly NormalizedField[];
  editable: boolean;
}

async function load(token: string): Promise<Loaded> {
  const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = getSupabaseAdmin();
  const { data: row, error } = await admin
    .from("registrations")
    .select(
      "id, organization_id, form_id, status, answers, registration_payments(status, created_at)",
    )
    .eq("public_token", token)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error("This registration link is not available.");
  const reg = row as unknown as {
    id: string;
    organization_id: string;
    form_id: string;
    status: string;
    answers: Record<string, RegistrationJson> | null;
    registration_payments: { status: string; created_at: string }[] | { status: string } | null;
  };
  const payments = Array.isArray(reg.registration_payments)
    ? [...reg.registration_payments].sort((a, b) => b.created_at.localeCompare(a.created_at))
    : reg.registration_payments
      ? [reg.registration_payments]
      : [];

  const { data: fieldRows, error: fieldError } = await admin
    .from("registration_form_fields")
    .select("field_key, label, field_type, is_required, is_system, help_text, position, config")
    .eq("form_id", reg.form_id)
    .order("position", { ascending: true });
  if (fieldError) throw new Error(fieldError.message);

  const fields = normalizeFields(
    withMandatoryEmail(
      ((fieldRows ?? []) as RegistrationFormFieldRow[]).map((field) => ({
        key: field.field_key,
        label: field.label,
        type: field.field_type,
        required: field.is_required,
        system: field.is_system,
        helpText: field.help_text,
        position: field.position,
        config: field.config as never,
      })),
    ),
  );

  return {
    id: reg.id,
    organization_id: reg.organization_id,
    status: reg.status,
    answers: reg.answers ?? {},
    fields,
    editable: canEditParticipantDetails({
      registrationStatus: reg.status,
      paymentStatus: payments[0]?.status ?? null,
    }),
  };
}

export const getPublicParticipantDetails = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => tokenSchema.parse(data))
  .handler(async ({ data }): Promise<PublicParticipantDetails> => {
    const loaded = await load(data.token);
    return { fields: loaded.fields, answers: loaded.answers, editable: loaded.editable };
  });

export const updatePublicParticipantDetails = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => updateSchema.parse(data))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const loaded = await load(data.token);
    if (!loaded.editable) {
      throw new Error("These details can no longer be changed. Please contact the organizer.");
    }
    // Photos are uploaded once with the registration; self-edit keeps them.
    const submitted: Record<string, unknown> = { ...data.answers };
    for (const field of loaded.fields) {
      if (isPhotoField(field)) submitted[field.key] = loaded.answers[field.key] ?? null;
    }
    const validation = validateRegistrationAnswers(loaded.fields, submitted);
    if (!validation.ok) {
      throw new Error(validation.issues.map((issue) => issue.message).join("\n"));
    }
    const projection = projectRegistration(validation.answers);
    if (projection.fullName === "") throw new Error("A full name is required.");

    const answers = validation.answers as unknown as Record<string, RegistrationJson>;
    const changed = Object.keys(answers).filter(
      (key) => JSON.stringify(answers[key] ?? null) !== JSON.stringify(loaded.answers[key] ?? null),
    );
    if (changed.length === 0) return { ok: true };

    const columns = {
      full_name: projection.fullName,
      normalized_name: projection.normalizedName,
      email: projection.email,
      phone: projection.phone,
      dob: projection.dob,
      rating: projection.rating,
      federation: projection.federation,
    };

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from("registrations")
      .update({ ...columns, answers } as never)
      .eq("id", loaded.id);
    if (error) throw new Error(error.message);

    // Per-tournament entries of an event registration carry the same person.
    const { error: childError } = await admin
      .from("registrations")
      .update({ ...columns, answers } as never)
      .eq("parent_registration_id", loaded.id);
    if (childError) throw new Error(childError.message);

    await admin.from("registration_events").insert({
      registration_id: loaded.id,
      organization_id: loaded.organization_id,
      event_type: "registrant_details_updated",
      from_status: loaded.status,
      to_status: loaded.status,
      actor_id: null,
      payload: { changed_keys: changed },
    } as never);

    return { ok: true };
  });
