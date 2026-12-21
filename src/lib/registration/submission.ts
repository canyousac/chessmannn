// Phase 2.4 — pure submission helpers (ADR-0027 §7).
//
// Projection and review formatting only. Validation, visibility, requirement,
// capacity, waitlist and duplicate rules all stay in their Phase 2.2 modules;
// nothing here re-implements them.

import { normalizeEmail, normalizeName, normalizePhone } from "./duplicate-scoring";
import type { NormalizedField } from "./fieldRegistry";
import { getFieldEntry } from "./fieldRegistry";
import { isSystemFieldKey, type FieldValue } from "./fieldTypes";
import { visibleFields, type RegistrationAnswers } from "./validation";
import { isPhotoField } from "./photo";
import { FEDERATION_IDS, FEDERATION_ID_LABELS } from "./federationIds";

/** Typed columns projected out of `answers` by the write path. */
export interface RegistrationProjection {
  fullName: string;
  normalizedName: string;
  email: string | null;
  phone: string | null;
  dob: string | null;
  rating: number | null;
  federation: string | null;
}

function text(value: FieldValue | undefined): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof value === "number") return String(value);
  return null;
}

function integer(value: FieldValue | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Math.trunc(Number(value));
  }
  return null;
}

/**
 * Projects the reserved system field keys out of validated answers. Unknown or
 * absent system fields simply stay null — the form builder guarantees only that
 * `full_name` exists.
 */
export function projectRegistration(answers: RegistrationAnswers): RegistrationProjection {
  const fullName = text(answers["full_name"]) ?? "";
  const email = text(answers["email"]);
  const phone = text(answers["phone"]);
  const dob = text(answers["dob"]);
  return {
    fullName,
    normalizedName: normalizeName(fullName),
    email: email ? normalizeEmail(email) : null,
    phone,
    dob,
    rating: integer(answers["rating"]),
    federation: text(answers["federation"]),
  };
}

/** Digits-only comparison form of a phone number, shared with the probe. */
export function projectionPhoneKey(projection: RegistrationProjection): string {
  return normalizePhone(projection.phone);
}

export interface ReviewRow {
  key: string;
  label: string;
  /** Human-readable rendering of the stored answer. */
  display: string;
  answered: boolean;
}

function optionLabel(field: NormalizedField, value: string): string {
  return field.config.options?.find((option) => option.value === value)?.label ?? value;
}

function displayValue(field: NormalizedField, value: FieldValue | undefined): string {
  if (
    field.type === "player_federation_ids" &&
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    return (
      FEDERATION_IDS.flatMap((key) =>
        value[key] ? [`${FEDERATION_ID_LABELS[key]}: ${value[key]}`] : [],
      ).join(" · ") || "—"
    );
  }
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) {
    const parts = value
      .filter((item): item is string => typeof item === "string")
      .map((item) => optionLabel(field, item));
    return parts.length > 0 ? parts.join(", ") : "—";
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return optionLabel(field, value);
  if (typeof (value as Record<string, FieldValue>)["path"] === "string") {
    return isPhotoField(field) ? "Photo added" : "File added";
  }
  return "—";
}

/**
 * Ordered, human-readable summary of the answers a registrant is about to
 * submit. Visibility comes from the engine, so conditional fields the user
 * never saw are never shown on the review screen.
 */
export function buildReviewRows(
  fields: readonly NormalizedField[],
  answers: RegistrationAnswers,
): readonly ReviewRow[] {
  return visibleFields(fields, answers)
    .filter((field) => getFieldEntry(field.type, field.key).renderer.collectsValue)
    .map((field) => {
      const value = answers[field.key];
      const display = displayValue(field, value);
      return {
        key: field.key,
        label: field.label,
        display,
        answered: display !== "—",
      };
    });
}

/** True when a form exposes the reserved `full_name` column the write path needs. */
export function hasRequiredSystemFields(fields: readonly NormalizedField[]): boolean {
  return fields.some((field) => isSystemFieldKey(field.key) && field.key === "full_name");
}
