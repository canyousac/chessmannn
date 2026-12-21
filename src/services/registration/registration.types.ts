// Phase 2.1 — registration intake layer types (ADR-0027).
//
// These mirror db/migrations/20260803000100_registration_forms.sql and
// 20260803000200_registrations.sql. They live here rather than in
// src/integrations/supabase/types.ts because that file is generated/managed;
// service code imports registration types from this module.

export type RegistrationFormStatus = "draft" | "published" | "closed";

/** `on_payment` is reserved for the QR Payments phase. */
export type RegistrationApprovalMode = "manual" | "auto" | "on_payment";

export type RegistrationDuplicatePolicy = "block" | "warn" | "allow";

/** `file` and `section_header` are reserved; they render from a later sub-phase. */
export type RegistrationFieldType =
  | "text"
  | "player_federation_ids"
  | "textarea"
  | "email"
  | "phone"
  | "number"
  | "date"
  | "select"
  | "multiselect"
  | "radio"
  | "checkbox"
  | "boolean"
  | "rating"
  | "federation"
  | "club"
  | "file"
  | "section_header";

/**
 * `payment_pending` and `checked_in` are reserved for the QR Payments and
 * Check-in phases. Nothing transitions into them in Phase 2.
 */
export type RegistrationStatus =
  | "pending"
  | "payment_pending"
  | "waitlisted"
  | "approved"
  | "checked_in"
  | "rejected"
  | "cancelled"
  | "withdrawn";

export type RegistrationSource = "public" | "organizer" | "import";

export type RegistrationJson =
  string | number | boolean | null | RegistrationJson[] | { [key: string]: RegistrationJson };

/** Statuses that consume a capacity seat. Derived on read — never stored. */
export const CAPACITY_CONSUMING_STATUSES: readonly RegistrationStatus[] = [
  "pending",
  "payment_pending",
  "approved",
  "checked_in",
];

export interface RegistrationFormRow {
  id: string;
  organization_id: string;
  tournament_id: string | null;
  event_id: string | null;
  name: string;
  description: string | null;
  status: RegistrationFormStatus;
  version: number;
  opens_at: string | null;
  closes_at: string | null;
  capacity: number | null;
  waitlist_enabled: boolean;
  approval_mode: RegistrationApprovalMode;
  duplicate_policy: RegistrationDuplicatePolicy;
  confirmation_message: string | null;
  coupon_enabled: boolean;
  coupon_code: string | null;
  coupon_discount: number | string | null;
  payment_entry_fee: number | string | null;
  /** Event forms only: participant tournament-selection rules. `{}` = defaults. */
  tournament_selection: Record<string, RegistrationJson>;
  /** Unguessable per-form token backing the public registration URL. */
  public_token: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RegistrationFormFieldRow {
  id: string;
  form_id: string;
  field_key: string;
  label: string;
  help_text: string | null;
  field_type: RegistrationFieldType;
  is_required: boolean;
  is_system: boolean;
  position: number;
  config: Record<string, RegistrationJson>;
  created_at: string;
  updated_at: string;
}

export interface RegistrationRow {
  id: string;
  organization_id: string;
  form_id: string;
  form_version: number;
  tournament_id: string | null;
  event_id: string | null;
  status: RegistrationStatus;
  source: RegistrationSource;
  sequence: number;
  /** Reserved for later human-facing numbering; always null in Phase 2.1. */
  registration_number: string | null;
  full_name: string;
  normalized_name: string;
  email: string | null;
  phone: string | null;
  dob: string | null;
  rating: number | null;
  federation: string | null;
  external_id: string | null;
  answers: Record<string, RegistrationJson>;
  player_id: string | null;
  tournament_player_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  public_token: string;
  submitted_at: string;
  created_at: string;
  updated_at: string;
}

export interface RegistrationEventRow {
  id: string;
  registration_id: string;
  organization_id: string;
  event_type: string;
  from_status: RegistrationStatus | null;
  to_status: RegistrationStatus | null;
  actor_id: string | null;
  payload: Record<string, RegistrationJson>;
  created_at: string;
}
