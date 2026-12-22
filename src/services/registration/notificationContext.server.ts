// Phase 5.4 — one place that resolves the notification context of a registration.
//
// Notification templates address the registrant by name and reference the
// tournament and the tracking link. Those facts live on the registration and
// its parents; this helper reads them (read-only, RLS-scoped) so every
// publisher call site ships a complete payload. It decides nothing.

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  formatEventDay,
  formatEventLocationLine,
  formatStartTime,
} from "@/lib/events/event-details";
import { parseBranding } from "@/lib/events/registration-branding";
import { resolveCanonicalRegistrationNumber } from "@/lib/registration/numbering";
import {
  buildPaymentUploadUrl,
  buildRegistrationTrackingUrl,
} from "@/lib/notifications/app-base-url.server";

export interface RegistrationNotificationContext {
  organizationId: string;
  organizationName: string | null;
  tournamentId: string | null;
  tournamentName: string | null;
  registrationId: string;
  registrationNumber: string | null;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  trackingUrl: string | null;
  /** Opens the public form at the payment step for this registration. */
  paymentUploadUrl: string | null;
  /** Formatted event day, e.g. "Sun 23 Aug 2026". */
  eventDate: string | null;
  /** Formatted start time, e.g. "10:00 AM". */
  eventTime: string | null;
  /** Resolved venue line (section override → event → organizer override). */
  venue: string | null;
  /**
   * The event's Social preview image (Events → Branding → Social preview
   * image), used as-is as the WhatsApp IMAGE header media. Never a logo, a form
   * image or any other field.
   */
  socialPreviewImageUrl: string | null;
}

export async function resolveRegistrationNotificationContext(
  supabase: SupabaseClient,
  registrationId: string,
): Promise<RegistrationNotificationContext | null> {
  const { data, error } = await supabase
    .from("registrations")
    .select(
      "id, organization_id, tournament_id, form_id, registration_number, full_name, email, phone, public_token",
    )
    .eq("id", registrationId)
    .maybeSingle();
  if (error || !data) return null;

  const row = data as unknown as {
    id: string;
    organization_id: string;
    tournament_id: string | null;
    form_id: string | null;
    registration_number: string | null;
    full_name: string | null;
    email: string | null;
    phone: string | null;
    public_token: string | null;
  };

  // Event-level parents store a legacy generic REG- number on their own row;
  // their tournament entries hold the canonical <CODE>-<SEQ4> number. Read
  // the stored entry value — never derive or generate one here.
  let registrationNumber = row.registration_number;
  if (row.tournament_id === null) {
    const { data: entries } = await supabase
      .from("registrations")
      .select("registration_number")
      .eq("parent_registration_id", row.id)
      .not("registration_number", "is", null)
      .order("sequence", { ascending: true });
    registrationNumber = resolveCanonicalRegistrationNumber({
      registration: {
        tournament_id: row.tournament_id,
        registration_number: row.registration_number,
      },
      entries: (entries ?? []) as Array<{ registration_number: string | null }>,
    });
  }

  let tournamentName: string | null = null;
  let eventDate: string | null = null;
  let eventTime: string | null = null;
  let venue: string | null = null;
  let socialPreviewImageUrl: string | null = null;

  if (row.tournament_id) {
    const { data: tournament } = await supabase
      .from("tournaments")
      .select("name, event_id, venue, start_date")
      .eq("id", row.tournament_id)
      .maybeSingle();
    const section = tournament as {
      name?: string | null;
      event_id?: string | null;
      venue?: string | null;
      start_date?: string | null;
    } | null;
    tournamentName = section?.name ?? null;

    if (section?.event_id) {
      const { data: eventRow } = await supabase
        .from("events")
        .select("start_date, venue, city, country, registration_branding")
        .eq("id", section.event_id)
        .maybeSingle();
      const parent = eventRow as {
        start_date?: string | null;
        venue?: string | null;
        city?: string | null;
        country?: string | null;
        registration_branding?: unknown;
      } | null;

      if (parent) {
        const branding = parseBranding(parent.registration_branding);
        eventDate = formatEventDay(section.start_date ?? parent.start_date ?? null);
        eventTime = formatStartTime(branding.details.start_time);
        venue = formatEventLocationLine(branding.details, {
          venue: section.venue ?? parent.venue ?? null,
          city: parent.city ?? null,
          country: parent.country ?? null,
        });
        socialPreviewImageUrl = branding.social.image;
      }
    }

    if (!eventDate) eventDate = formatEventDay(section?.start_date ?? null);
    if (!venue) venue = section?.venue ?? null;
  }

  let formToken: string | null = null;
  if (row.form_id) {
    const { data: form } = await supabase
      .from("registration_forms")
      .select("public_token")
      .eq("id", row.form_id)
      .maybeSingle();
    formToken = (form as { public_token?: string | null } | null)?.public_token ?? null;
  }

  const { data: organization } = await supabase
    .from("organizations")
    .select("name")
    .eq("id", row.organization_id)
    .maybeSingle();

  return {
    organizationId: row.organization_id,
    organizationName: (organization as { name?: string | null } | null)?.name ?? null,
    tournamentId: row.tournament_id,
    tournamentName,
    registrationId: row.id,
    registrationNumber,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    trackingUrl: buildRegistrationTrackingUrl(row.public_token),
    eventDate,
    eventTime,
    venue,
    socialPreviewImageUrl,
    paymentUploadUrl: buildPaymentUploadUrl(formToken, row.public_token),
  };
}
