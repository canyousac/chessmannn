// Phase 2.2 — registration field model (ADR-0027 §2, §3).
//
// Pure types only: no React, no Supabase, no server functions. The runtime
// registry lives in `fieldRegistry.ts` and consumes these shapes.

import type {
  RegistrationFieldType,
  RegistrationJson,
} from "@/services/registration/registration.types";

export type { RegistrationFieldType, RegistrationJson };

/**
 * Field types reserved for later product phases. They are intentionally absent
 * from the registry so a form referencing one is rejected rather than silently
 * rendered as text. (Photo is available as an image-only `file` preset.)
 */
export const RESERVED_FIELD_TYPES = ["signature", "payment_screenshot"] as const;

export type ReservedFieldType = (typeof RESERVED_FIELD_TYPES)[number];

/** Value shapes a field can hold once normalized. */
export type FieldValue = RegistrationJson;

export interface FieldOption {
  value: string;
  label: string;
  /** Disabled options still validate if already stored, but are not offered. */
  disabled?: boolean;
}

export type ConditionOperator =
  | "equals"
  | "not_equals"
  | "in"
  | "not_in"
  | "contains"
  | "is_empty"
  | "is_not_empty"
  | "gt"
  | "gte"
  | "lt"
  | "lte";

export interface FieldConditionClause {
  /** `field_key` of another field in the same form. */
  field: string;
  operator: ConditionOperator;
  value?: RegistrationJson;
}

export interface FieldConditionGroup {
  /** Every clause must hold. */
  all?: FieldConditionClause[];
  /** At least one clause must hold. */
  any?: FieldConditionClause[];
}

export type FieldCondition = FieldConditionClause | FieldConditionGroup;

/**
 * Normalized per-field configuration. Every key is optional; the registry
 * decides which keys a given type honours, and `fieldConfig.ts` rejects keys
 * that a type does not support.
 */
export interface FieldConfig {
  requiredIds?: Partial<Record<"fide_id" | "aicf_id" | "ksca_id", boolean>>;
  placeholder?: string;
  /** text / textarea */
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  /** number / rating */
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  /** date (ISO `YYYY-MM-DD`) */
  minDate?: string;
  maxDate?: string;
  /** select / multiselect / radio */
  options?: FieldOption[];
  minSelections?: number;
  maxSelections?: number;
  /** checkbox / boolean */
  mustAccept?: boolean;
  /** file */
  allowedExtensions?: string[];
  maxSizeBytes?: number;
  /** presentation / logic */
  hidden?: boolean;
  visibleWhen?: FieldCondition;
  requiredWhen?: FieldCondition;
  /**
   * Organizer-configured initial answer used when no explicit answer exists.
   * An explicit empty value remains empty and is still subject to validation.
   */
  defaultValue?: RegistrationJson;
}

/** A single field of a registration form, independent of persistence shape. */
export interface RegistrationFieldDescriptor {
  key: string;
  label: string;
  type: RegistrationFieldType;
  required: boolean;
  /** System fields are projected into typed columns and cannot be deleted. */
  system?: boolean;
  helpText?: string | null;
  position?: number;
  config?: FieldConfig;
}

/** Reserved system field keys projected into typed `registrations` columns. */
export const SYSTEM_FIELD_KEYS = [
  "full_name",
  "email",
  "phone",
  "dob",
  "rating",
  "federation",
] as const;

export type SystemFieldKey = (typeof SYSTEM_FIELD_KEYS)[number];

/** The expected field type for each reserved system key. */
export const SYSTEM_FIELD_TYPES: Readonly<Record<SystemFieldKey, RegistrationFieldType>> = {
  full_name: "text",
  email: "email",
  phone: "phone",
  dob: "date",
  rating: "rating",
  federation: "federation",
};

export function isSystemFieldKey(key: string): key is SystemFieldKey {
  return (SYSTEM_FIELD_KEYS as readonly string[]).includes(key);
}

/** Thrown for any malformed field or form configuration. */
export class RegistrationConfigError extends Error {
  readonly fieldKey: string | null;

  constructor(message: string, fieldKey: string | null = null) {
    super(fieldKey ? `[${fieldKey}] ${message}` : message);
    this.name = "RegistrationConfigError";
    this.fieldKey = fieldKey;
  }
}
