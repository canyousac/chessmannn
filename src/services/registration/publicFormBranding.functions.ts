// Public read of a registration form's own branding, keyed by its public token.
//
// The registration form is the source of truth (see
// `formBranding.functions.ts`); `events.registration_branding` remains a legacy
// fallback. Never throws: a form without branding renders the built-in design.

import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  emptyBranding,
  parseBranding,
  type EventRegistrationBranding,
} from "@/lib/events/registration-branding";

const tokenSchema = z.object({ token: z.string().trim().min(8).max(128) });

function anonClient() {
  return createClient(
    process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"]!,
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"]!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

function isEmptyDocument(value: unknown): boolean {
  return !value || typeof value !== "object" || Object.keys(value as object).length === 0;
}

/** Anonymous read for the public registration landing page. Never throws. */
export const getPublicFormBranding = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => tokenSchema.parse(data))
  .handler(async ({ data }): Promise<EventRegistrationBranding> => {
    try {
      if (!process.env["SUPABASE_URL"] && !process.env["VITE_SUPABASE_URL"]) return emptyBranding;
      const supabase = anonClient();

      const { data: formRow } = await supabase
        .from("registration_forms")
        .select("event_id, registration_branding")
        .eq("public_token", data.token)
        .maybeSingle();
      if (!formRow) return emptyBranding;

      const form = formRow as unknown as {
        event_id: string | null;
        registration_branding: unknown;
      };
      if (!isEmptyDocument(form.registration_branding))
        return parseBranding(form.registration_branding);

      // Legacy fallback: branding still stored on the parent event.
      if (form.event_id) {
        const { data: eventRow } = await supabase
          .from("events")
          .select("registration_branding")
          .eq("id", form.event_id)
          .maybeSingle();
        const document = (eventRow as { registration_branding?: unknown } | null)
          ?.registration_branding;
        if (!isEmptyDocument(document)) return parseBranding(document);
      }

      return emptyBranding;
    } catch {
      return emptyBranding;
    }
  });
