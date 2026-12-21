// Registration-page branding, owned by the registration form.
//
// The form is the source of truth. `events.registration_branding` is kept as a
// read-only fallback so existing event branding keeps rendering until the
// organizer saves once (or the backfill migration runs).

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  emptyBranding,
  parseBranding,
  type EventRegistrationBranding,
} from "@/lib/events/registration-branding";
import { brandingDocumentSchema } from "@/services/registration/brandingSchema";

const formIdSchema = z.object({ formId: z.guid() });
const saveSchema = z.object({ formId: z.guid(), branding: brandingDocumentSchema });

function isEmptyDocument(value: unknown): boolean {
  return !value || typeof value !== "object" || Object.keys(value as object).length === 0;
}

/** Organizer read — RLS scoped by the existing registration_forms policies. */
export const getFormBranding = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => formIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventRegistrationBranding> => {
    const { data: row, error } = await context.supabase
      .from("registration_forms")
      .select("registration_branding, event_id")
      .eq("id", data.formId)
      .maybeSingle();
    if (error || !row) return emptyBranding;

    const form = row as unknown as { registration_branding: unknown; event_id: string | null };
    if (!isEmptyDocument(form.registration_branding)) {
      return parseBranding(form.registration_branding);
    }

    // Legacy fallback: branding that still lives on the owning event.
    if (form.event_id) {
      const { data: event } = await context.supabase
        .from("events")
        .select("registration_branding")
        .eq("id", form.event_id)
        .maybeSingle();
      if (event) {
        return parseBranding((event as { registration_branding: unknown }).registration_branding);
      }
    }
    return emptyBranding;
  });

/** Organizer write — branding is stored on the form only. */
export const saveFormBranding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveSchema.parse(data))
  .handler(async ({ data, context }): Promise<EventRegistrationBranding> => {
    const { data: row, error } = await context.supabase
      .from("registration_forms")
      .update({ registration_branding: data.branding })
      .eq("id", data.formId)
      .select("registration_branding")
      .single();
    if (error) throw new Error(error.message);
    return parseBranding((row as { registration_branding: unknown }).registration_branding);
  });
