// Phase 2.3 — registration form templates (ADR-0027 §6).
//
// Pure data only. A template is a name, a settings hint and a list of engine
// field descriptors; applying one is `fromDescriptors(template.fields)`.

import { fromDescriptors, type BuilderField } from "./builder";
import type { RegistrationFieldDescriptor } from "./fieldTypes";

export type RegistrationTemplateId = "minimal" | "school" | "fide_open" | "paid_open";

/**
 * Advisory money hint carried by a template. Templates never write
 * `tournament_payment_settings`: the payment settings panel remains the only
 * writer, so `validateTournamentPaymentSettings` stays the single authority.
 */
export interface RegistrationTemplatePaymentHint {
  entryFee: number;
  currency: string;
  provider: "qr_upi";
}

export interface RegistrationTemplateSettings {
  waitlistEnabled: boolean;
  approvalMode: "manual" | "auto" | "on_payment";
  duplicatePolicy: "block" | "warn" | "allow";
  /** Present only on templates that expect an entry fee. */
  payment?: RegistrationTemplatePaymentHint;
}

export interface RegistrationTemplate {
  id: RegistrationTemplateId;
  name: string;
  description: string;
  settings: RegistrationTemplateSettings;
  fields: readonly RegistrationFieldDescriptor[];
}

const NAME_FIELD: RegistrationFieldDescriptor = {
  key: "full_name",
  label: "Full name",
  type: "text",
  required: true,
  system: true,
  helpText: "As it should appear in pairings and standings.",
  config: { maxLength: 120, placeholder: "e.g. Magnus Carlsen" },
};

const EMAIL_FIELD: RegistrationFieldDescriptor = {
  key: "email",
  label: "Email",
  type: "email",
  required: true,
  system: true,
  helpText: "Used for confirmation and pairing updates.",
  config: { placeholder: "you@example.com" },
};

const PHONE_FIELD: RegistrationFieldDescriptor = {
  key: "phone",
  label: "Phone",
  type: "phone",
  required: false,
  system: true,
  helpText: null,
  config: { placeholder: "90000 00000" },
};

const DOB_FIELD: RegistrationFieldDescriptor = {
  key: "dob",
  label: "Date of birth",
  type: "date",
  required: true,
  system: true,
  helpText: "Used to place the player in an age category.",
  config: {},
};

const RATING_FIELD: RegistrationFieldDescriptor = {
  key: "rating",
  label: "Rating",
  type: "rating",
  required: false,
  system: true,
  helpText: "Leave blank if unrated.",
  config: { min: 0, max: 3500 },
};

const FEDERATION_FIELD: RegistrationFieldDescriptor = {
  key: "federation",
  label: "Federation",
  type: "federation",
  required: true,
  system: true,
  helpText: "Three-letter FIDE country code, e.g. IND.",
  config: {},
};

const FREE_TEMPLATES: readonly RegistrationTemplate[] = [
  {
    id: "minimal",
    name: "Minimal",
    description: "Name, phone and email — the fastest form to publish.",
    settings: { waitlistEnabled: false, approvalMode: "auto", duplicatePolicy: "warn" },
    fields: [NAME_FIELD, { ...PHONE_FIELD, required: true }, EMAIL_FIELD],
  },
  {
    id: "school",
    name: "School tournament",
    description: "Student details, class/section, guardian contact and consent.",
    settings: { waitlistEnabled: true, approvalMode: "manual", duplicatePolicy: "block" },
    fields: [
      { ...NAME_FIELD, label: "Student full name" },
      { ...EMAIL_FIELD, label: "Guardian email" },
      { ...PHONE_FIELD, label: "Guardian phone", required: true },
      DOB_FIELD,
      {
        key: "school_name",
        label: "School",
        type: "text",
        required: true,
        helpText: null,
        config: { maxLength: 160, placeholder: "School name" },
      },
      {
        key: "grade",
        label: "Class / grade",
        type: "select",
        required: true,
        helpText: null,
        config: {
          options: [
            { value: "u7", label: "Under 7" },
            { value: "u9", label: "Under 9" },
            { value: "u11", label: "Under 11" },
            { value: "u13", label: "Under 13" },
            { value: "u15", label: "Under 15" },
            { value: "u17", label: "Under 17" },
          ],
        },
      },
      {
        key: "section",
        label: "Section",
        type: "radio",
        required: true,
        helpText: "Beginners play a shorter schedule.",
        config: {
          options: [
            { value: "beginner", label: "Beginner" },
            { value: "open", label: "Open" },
          ],
        },
      },
      { ...RATING_FIELD, config: { min: 0, max: 2200 } },
      {
        key: "consent",
        label: "I confirm my child may take part in this tournament",
        type: "checkbox",
        required: true,
        helpText: null,
        config: { mustAccept: true },
      },
    ],
  },
  {
    id: "fide_open",
    name: "FIDE rated open",
    description: "FIDE ID, federation, rating, title and accommodation options.",
    settings: { waitlistEnabled: true, approvalMode: "manual", duplicatePolicy: "block" },
    fields: [
      NAME_FIELD,
      EMAIL_FIELD,
      { ...PHONE_FIELD, required: true },
      DOB_FIELD,
      FEDERATION_FIELD,
      { ...RATING_FIELD, required: true },
      {
        key: "fide_id",
        label: "FIDE ID",
        type: "text",
        required: false,
        helpText: "Leave blank if you do not have one yet.",
        config: { pattern: "^[0-9]{5,12}$", placeholder: "e.g. 1503014", maxLength: 12 },
      },
      {
        key: "title",
        label: "FIDE title",
        type: "select",
        required: false,
        helpText: null,
        config: {
          options: [
            { value: "none", label: "None" },
            { value: "cm", label: "CM" },
            { value: "fm", label: "FM" },
            { value: "im", label: "IM" },
            { value: "gm", label: "GM" },
            { value: "wcm", label: "WCM" },
            { value: "wfm", label: "WFM" },
            { value: "wim", label: "WIM" },
            { value: "wgm", label: "WGM" },
          ],
          defaultValue: "none",
        },
      },
      {
        key: "club",
        label: "Club",
        type: "club",
        required: false,
        helpText: null,
        config: { maxLength: 120 },
      },
      {
        key: "logistics",
        label: "Logistics",
        type: "section_header",
        required: false,
        helpText: "Optional travel and stay details.",
        config: {},
      },
      {
        key: "needs_accommodation",
        label: "I need accommodation",
        type: "boolean",
        required: false,
        helpText: null,
        config: {},
      },
      {
        key: "room_type",
        label: "Room type",
        type: "radio",
        required: false,
        helpText: null,
        config: {
          options: [
            { value: "shared", label: "Shared" },
            { value: "single", label: "Single" },
          ],
          visibleWhen: { field: "needs_accommodation", operator: "equals", value: true },
          requiredWhen: { field: "needs_accommodation", operator: "equals", value: true },
        },
      },
      {
        key: "notes",
        label: "Anything else we should know?",
        type: "textarea",
        required: false,
        helpText: null,
        config: { maxLength: 1000, placeholder: "Optional" },
      },
    ],
  },
];

const FIDE_OPEN_FIELDS = FREE_TEMPLATES[2]!.fields;

/**
 * Paid entry open. Same field set as the FIDE rated open, but the form waits on
 * a verified payment before approval (`on_payment`). The entry fee itself is
 * configured in Tournament → Payments → Settings; the hint below is advisory.
 */
const PAID_OPEN_TEMPLATE: RegistrationTemplate = {
  id: "paid_open",
  name: "Paid open (entry fee)",
  description: "FIDE open fields with approval held until the entry fee payment is verified.",
  settings: {
    waitlistEnabled: true,
    approvalMode: "on_payment",
    duplicatePolicy: "block",
    payment: { entryFee: 500, currency: "INR", provider: "qr_upi" },
  },
  fields: FIDE_OPEN_FIELDS,
};

export const REGISTRATION_TEMPLATES: readonly RegistrationTemplate[] = [
  ...FREE_TEMPLATES,
  PAID_OPEN_TEMPLATE,
];

export function getRegistrationTemplate(id: string): RegistrationTemplate | null {
  return REGISTRATION_TEMPLATES.find((template) => template.id === id) ?? null;
}

/** Applies a template, replacing the current draft fields. */
export function applyTemplate(id: string): readonly BuilderField[] {
  const template = getRegistrationTemplate(id);
  if (!template) return [];
  return fromDescriptors(template.fields);
}
