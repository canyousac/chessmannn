// Server-only resolution of the effective branding for a public event page.
//
// Branding is owned by the registration form; the event document remains a
// legacy fallback so pages branded before the move keep rendering unchanged.

import { createClient } from "@supabase/supabase-js";
import { getRequestHeader } from "@tanstack/react-start/server";

import {
  emptyBranding,
  parseBranding,
  type EventRegistrationBranding,
} from "@/lib/events/registration-branding";

/**
 * Reads run as the caller: anonymous visitors stay anonymous, and a signed-in
 * organizer previewing an unpublished event keeps their own RLS visibility.
 * Without the bearer token an organizer preview resolved to no event row at
 * all, so the page fell back to empty branding (no terms, no details).
 */
function anonClient() {
  let authorization = "";
  try {
    authorization = getRequestHeader("authorization") ?? getRequestHeader("Authorization") ?? "";
  } catch {
    authorization = "";
  }
  return createClient(
    process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"]!,
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"]!,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      ...(authorization ? { global: { headers: { Authorization: authorization } } } : {}),
    },
  );
}

function isEmptyDocument(value: unknown): boolean {
  return !value || typeof value !== "object" || Object.keys(value as object).length === 0;
}

/** Published registration form branding for an event, if any. */
export async function loadFormBrandingForEvent(eventId: string): Promise<unknown> {
  const { data } = await anonClient()
    .from("registration_forms")
    .select("registration_branding")
    .eq("event_id", eventId)
    .eq("status", "published")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as { registration_branding?: unknown } | null)?.registration_branding ?? null;
}

/** Branding for the exact published form selected by the registration read. */
export async function loadPublishedFormBranding(formId: string): Promise<unknown> {
  const { data } = await anonClient()
    .from("registration_forms")
    .select("registration_branding")
    .eq("id", formId)
    .eq("status", "published")
    .maybeSingle();
  return (data as { registration_branding?: unknown } | null)?.registration_branding ?? null;
}

/** Form branding first, then the legacy event document. */
export async function resolveBranding(
  eventId: string | null,
  eventDocument: unknown,
): Promise<EventRegistrationBranding> {
  if (eventId) {
    const formDocument = await loadFormBrandingForEvent(eventId);
    if (!isEmptyDocument(formDocument)) return parseBranding(formDocument);
  }
  return eventDocument ? parseBranding(eventDocument) : emptyBranding;
}

/** Effective branding for a public event slug. Never throws. */
export async function resolvePublicEventBranding(slug: string): Promise<EventRegistrationBranding> {
  try {
    const { data } = await anonClient()
      .from("events")
      .select("id, registration_branding")
      .eq("slug", slug)
      .maybeSingle();
    if (!data) return emptyBranding;
    const row = data as unknown as { id: string; registration_branding: unknown };
    return await resolveBranding(row.id, row.registration_branding);
  } catch {
    return emptyBranding;
  }
}

/** Public branding bound to the authoritative event-level registration form. */
export async function resolvePublicEventFormBranding(
  slug: string,
  formId: string | null,
): Promise<EventRegistrationBranding> {
  if (formId) {
    const formDocument = await loadPublishedFormBranding(formId);
    if (!isEmptyDocument(formDocument)) return parseBranding(formDocument);
  }
  return resolvePublicEventBranding(slug);
}
