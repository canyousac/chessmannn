// Server-only resolution of the organizer's optional Community WhatsApp link
// for the registrant-facing status page.
//
// There is no second storage location: the value lives in the same registration
// branding document the public landing page reads (`details.whatsapp_url`).
// The registration's own public register path tells us which document applies,
// which works for event forms with tournaments and with zero tournaments alike.

import { createClient } from "@supabase/supabase-js";

import { parseBranding } from "@/lib/events/registration-branding";
import { sanitizeWhatsappUrl } from "@/lib/events/event-details";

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

/** `null` whenever the organizer has not provided a valid link. Never throws. */
export async function resolveCommunityWhatsappUrl(
  registerPath: string | null,
): Promise<string | null> {
  if (!registerPath) return null;
  try {
    const supabase = anonClient();
    const eventMatch = /^\/register\/event\/([^/?#]+)/.exec(registerPath);
    const tokenMatch = /^\/register\/([^/?#]+)$/.exec(registerPath);

    if (eventMatch?.[1]) {
      const slug = decodeURIComponent(eventMatch[1]);
      const { data } = await supabase
        .from("events")
        .select("id, registration_branding")
        .eq("slug", slug)
        .maybeSingle();
      if (!data) return null;
      const event = data as unknown as { id: string; registration_branding: unknown };

      const { data: formRow } = await supabase
        .from("registration_forms")
        .select("registration_branding")
        .eq("event_id", event.id)
        .eq("status", "published")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const formDocument = (formRow as { registration_branding?: unknown } | null)
        ?.registration_branding;

      const document = !isEmptyDocument(formDocument) ? formDocument : event.registration_branding;
      if (isEmptyDocument(document)) return null;
      return sanitizeWhatsappUrl(parseBranding(document).details.whatsapp_url);
    }

    if (tokenMatch?.[1]) {
      const token = decodeURIComponent(tokenMatch[1]);
      const { data } = await supabase
        .from("registration_forms")
        .select("event_id, registration_branding")
        .eq("public_token", token)
        .maybeSingle();
      if (!data) return null;
      const form = data as unknown as { event_id: string | null; registration_branding: unknown };

      if (!isEmptyDocument(form.registration_branding)) {
        return sanitizeWhatsappUrl(parseBranding(form.registration_branding).details.whatsapp_url);
      }
      if (form.event_id) {
        const { data: eventRow } = await supabase
          .from("events")
          .select("registration_branding")
          .eq("id", form.event_id)
          .maybeSingle();
        const document = (eventRow as { registration_branding?: unknown } | null)
          ?.registration_branding;
        if (!isEmptyDocument(document)) {
          return sanitizeWhatsappUrl(parseBranding(document).details.whatsapp_url);
        }
      }
    }

    return null;
  } catch {
    return null;
  }
}
