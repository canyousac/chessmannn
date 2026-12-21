// Server-only data access for the public event share preview.
//
// The event row itself is readable anonymously (existing RLS policy). The
// organization logo is not exposed to `anon`, so the fallback logo is read with
// the privileged client — it returns nothing but the already-public brand image
// URL and never leaves the server.

import { createClient } from "@supabase/supabase-js";

import { resolveEventBanner } from "@/lib/events/registration-branding";
import { resolveBranding } from "@/services/events/publicBranding.server";
import type { EventSocialInput } from "@/lib/events/social-meta";
import { resolveAppBaseUrl } from "@/lib/notifications/app-base-url.server";
import { parseBranding } from "@/lib/events/registration-branding";
import { publicRegistrationPath } from "@/lib/registration/public-link";

function anonClient() {
  return createClient(
    process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"]!,
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"]!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

interface EventRow {
  id: string;
  name: string;
  description: string | null;
  venue: string | null;
  city: string | null;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string | null;
  organization_id: string | null;
  registration_branding: unknown;
}

/** Public event brand values for `buildEventSocialMeta`. */
export async function loadEventSocialInput(slug: string): Promise<EventSocialInput> {
  const origin = resolveAppBaseUrl();
  const { data: row } = await anonClient()
    .from("events")
    .select(
      "id, name, description, venue, city, country, start_date, end_date, status, organization_id, registration_branding",
    )
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();

  if (!row) return { slug, origin };
  const event = row as unknown as EventRow;
  const branding = await resolveBranding(event.id, event.registration_branding);

  let organizationLogoUrl: string | null = null;
  let organizationName: string | null = null;
  if (event.organization_id) {
    try {
      const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: org } = await getSupabaseAdmin()
        .from("organizations")
        .select("name, logo_url")
        .eq("id", event.organization_id)
        .maybeSingle();
      organizationLogoUrl = (org as { logo_url?: string | null } | null)?.logo_url ?? null;
      organizationName = (org as { name?: string | null } | null)?.name ?? null;
    } catch {
      organizationLogoUrl = null;
    }
  }

  return {
    slug,
    name: event.name,
    description: event.description,
    venue: event.venue,
    city: event.city,
    country: event.country,
    startDate: event.start_date,
    endDate: event.end_date,
    registrationOpen: event.status === "published" || event.status === "running",
    bannerUrl: resolveEventBanner(branding.hero),
    socialImageUrl: branding.social.image,
    socialTitle: branding.social.title,
    socialDescription: branding.social.description,
    organizationLogoUrl,
    organizationName,
    origin,
  };
}

function isEmptyDocument(value: unknown): boolean {
  return !value || typeof value !== "object" || Object.keys(value as object).length === 0;
}

/**
 * Share-preview values for a tournament registration form (`/register/$token`).
 * The form's own branding is the source of truth; the parent event document is
 * the legacy fallback. Only a published or closed form resolves.
 */
export async function loadFormSocialInput(
  token: string,
  sharedPath?: string,
): Promise<EventSocialInput> {
  const origin = resolveAppBaseUrl();
  const path = sharedPath ?? publicRegistrationPath(token);
  const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = getSupabaseAdmin();
  const { data: formRow } = await admin
    .from("registration_forms")
    .select("name, status, organization_id, event_id, tournament_id, registration_branding")
    .eq("public_token", token)
    .in("status", ["published", "closed"])
    .maybeSingle();
  if (!formRow) return { slug: token, path, origin };
  const form = formRow as unknown as {
    name: string;
    status: string;
    organization_id: string | null;
    event_id: string | null;
    tournament_id: string | null;
    registration_branding: unknown;
  };

  let tournamentName: string | null = null;
  let eventId = form.event_id;
  if (form.tournament_id) {
    const { data: t } = await admin
      .from("tournaments")
      .select("name, event_id")
      .eq("id", form.tournament_id)
      .maybeSingle();
    const row = t as { name?: string | null; event_id?: string | null } | null;
    tournamentName = row?.name ?? null;
    eventId = eventId ?? row?.event_id ?? null;
  }

  let event: Partial<EventRow> | null = null;
  if (eventId) {
    const { data: ev } = await admin
      .from("events")
      .select(
        "name, description, venue, city, country, start_date, end_date, registration_branding",
      )
      .eq("id", eventId)
      .neq("status", "draft")
      .maybeSingle();
    event = (ev as Partial<EventRow> | null) ?? null;
  }

  const document = !isEmptyDocument(form.registration_branding)
    ? form.registration_branding
    : event?.registration_branding;
  const branding = parseBranding(document ?? {});

  let organizationLogoUrl: string | null = null;
  let organizationName: string | null = null;
  if (form.organization_id) {
    const { data: org } = await admin
      .from("organizations")
      .select("name, logo_url")
      .eq("id", form.organization_id)
      .maybeSingle();
    organizationLogoUrl = (org as { logo_url?: string | null } | null)?.logo_url ?? null;
    organizationName = (org as { name?: string | null } | null)?.name ?? null;
  }

  return {
    slug: token,
    path,
    name: tournamentName ?? event?.name ?? form.name,
    description: event?.description ?? null,
    venue: event?.venue ?? null,
    city: event?.city ?? null,
    country: event?.country ?? null,
    startDate: event?.start_date ?? null,
    endDate: event?.end_date ?? null,
    registrationOpen: form.status === "published",
    bannerUrl: resolveEventBanner(branding.hero),
    socialImageUrl: branding.social.image,
    socialTitle: branding.social.title,
    socialDescription: branding.social.description,
    organizationLogoUrl,
    organizationName,
    origin,
  };
}
