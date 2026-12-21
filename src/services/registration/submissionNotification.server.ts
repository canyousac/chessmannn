// Phase 5.5 — where `registration.submitted` is published from.
//
// The event describes one fact: "the registrant finished what the form asked
// of them". For a free tournament that moment is the intake write. For a paid
// tournament the journey only ends when the payment screenshot lands, so the
// same event is published from the payment step instead.
//
// Both paths call the helper below, keyed by the registration's own
// unguessable public token. Publishing is best-effort and idempotent: the
// publisher keys on `registration.submitted:<registration_id>`, so uploading a
// second screenshot before review never sends a second message.

import type { SupabaseClient } from "@supabase/supabase-js";

import { buildRegistrationTrackingUrl } from "@/lib/notifications/app-base-url.server";
import { publishRegistrationSubmitted } from "@/lib/notifications/publishers";

interface SubmissionNotificationContext {
  registration_id: string;
  organization_id: string;
  organization_name: string | null;
  tournament_id: string | null;
  tournament_name: string | null;
  registration_number: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  submitted_at: string | null;
}

export interface SubmissionNotificationOverrides {
  organizationName?: string | null;
  tournamentName?: string | null;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
}

/**
 * Publishes `registration.submitted` for the registration behind `publicToken`.
 * Every failure is swallowed — a notification must never affect the
 * registration or payment transaction that just committed.
 */
export async function publishRegistrationSubmittedByToken(
  supabase: SupabaseClient,
  publicToken: string,
  overrides: SubmissionNotificationOverrides = {},
): Promise<void> {
  try {
    const { data, error } = await supabase.rpc("public_registration_notification_context", {
      _token: publicToken,
    });
    if (error || !data) return;
    const context = data as unknown as SubmissionNotificationContext;

    const fullName = overrides.fullName ?? context.full_name;
    if (!fullName) return;

    await publishRegistrationSubmitted({
      organizationId: context.organization_id,
      organizationName: overrides.organizationName ?? context.organization_name,
      tournamentId: context.tournament_id,
      tournamentName: overrides.tournamentName ?? context.tournament_name,
      registrationId: context.registration_id,
      registrationNumber: context.registration_number,
      fullName,
      email: overrides.email ?? context.email,
      phone: overrides.phone ?? context.phone,
      trackingUrl: buildRegistrationTrackingUrl(publicToken),
      submittedAt: context.submitted_at ?? new Date().toISOString(),
    });
  } catch (cause) {
    console.error("[notifications] registration.submitted wiring failed", cause);
  }
}
