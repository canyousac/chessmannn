// Phase 2.4 — public registration payload types (ADR-0027 §7).
//
// These mirror the JSON returned by `public_registration_view` and
// `public_submit_registration` in
// db/migrations/20260803000300_public_registration.sql.

import type { RegistrationAvailabilityState } from "@/lib/registration/availability";
import type { RegistrationFieldDescriptor } from "@/lib/registration/fieldTypes";
import type { RegistrationFormStatus, RegistrationStatus } from "./registration.types";

export interface PublicRegistrationFormSummary {
  id: string;
  name: string;
  description: string | null;
  status: RegistrationFormStatus;
  version: number;
  opens_at: string | null;
  closes_at: string | null;
  capacity: number | null;
  waitlist_enabled: boolean;
  confirmation_message: string | null;
  venue: string | null;
  entry_fee: string | null;
  contact_name: string | null;
  contact_email: string | null;
  rules: string | null;
}

export interface PublicRegistrationTournament {
  name: string;
  slug: string;
  status: string;
  is_public: boolean;
}

export interface PublicRegistrationEvent {
  name: string;
  venue: string | null;
  city: string | null;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
  website: string | null;
  contact_email: string | null;
  /** "About the event" text (resolved server-side; absent from the view RPC). */
  description?: string | null;
  status: string;
}

export interface PublicRegistrationCounts {
  approved: number;
  pending: number;
  waitlisted: number;
}

export interface PublicRegistrationView {
  form: PublicRegistrationFormSummary;
  fields: RegistrationFieldDescriptor[];
  organization: { name: string };
  tournament: PublicRegistrationTournament | null;
  event: PublicRegistrationEvent | null;
  counts: PublicRegistrationCounts;
  /** Server-resolved availability, from the shared capacity engine. */
  availability: {
    isUnlimited: boolean;
    isFull: boolean;
    availableSeats: number | null;
    waitlisted: number;
    decision: "accept" | "waitlist" | "reject";
    reason: string;
    /** Distinguishes open / not_open_yet / closed / full / unavailable. */
    state: RegistrationAvailabilityState;
  };
  /** `closed`, an elapsed window or an archived parent all block submission. */
  acceptingSubmissions: boolean;
  closedReason: string | null;
}

export interface PublicRegistrationReceipt {
  reference: string;
  /**
   * Phase 3.1: the registration's own unguessable token. The payment step keys
   * every anonymous payment call by it (ADR-0028 §6).
   */
  registrationToken: string;
  status: RegistrationStatus;
  waitlistPosition: number | null;
  /** Present when the duplicate engine flagged similar registrations. */
  duplicateNotice: string | null;
  confirmationMessage: string | null;
}
