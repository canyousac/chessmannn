// Phase 2.2 — the dynamic validation compiler (ADR-0027 §3).
//
// `buildRegistrationSchema` is the single validation source of truth: the
// organizer builder preview, the public registration form, the server write
// path and future APIs all compile the same field descriptors here.

import { z } from "zod";
import { FEDERATION_IDS } from "./federationIds";

import { evaluateCondition, isEmptyValue } from "./fieldConfig";
import { getFieldEntry, normalizeFields, type NormalizedField } from "./fieldRegistry";
import type { FieldValue, RegistrationFieldDescriptor } from "./fieldTypes";

export type RegistrationAnswers = Record<string, FieldValue>;

export interface RegistrationSchemaOptions {
  /**
   * When true (the default) answers for hidden/invisible fields are dropped
   * instead of rejected — the client may keep stale values in state.
   */
  stripInvisible?: boolean;
  /** Reject answers whose key is not part of the form. Default: true. */
  rejectUnknownKeys?: boolean;
}

export type RegistrationSchema = z.ZodType<RegistrationAnswers, unknown>;

/** Fields whose visibility resolves to true for a given answer set. */
export function visibleFields(
  fields: readonly NormalizedField[],
  answers: Readonly<Record<string, unknown>>,
): readonly NormalizedField[] {
  return fields.filter((field) => isFieldVisible(field, answers));
}

export function isFieldVisible(
  field: NormalizedField,
  answers: Readonly<Record<string, unknown>>,
): boolean {
  if (field.config.hidden) return false;
  return evaluateCondition(field.config.visibleWhen, answers);
}

export function isFieldRequired(
  field: NormalizedField,
  answers: Readonly<Record<string, unknown>>,
): boolean {
  if (!isFieldVisible(field, answers)) return false;
  const entry = getFieldEntry(field.type, field.key);
  if (!entry.renderer.collectsValue) return false;
  if (field.required) return true;
  if (!field.config.requiredWhen) return false;
  return evaluateCondition(field.config.requiredWhen, answers);
}

/** Compiles the per-field value validator for a single normalized field. */
export function buildFieldValidator(field: NormalizedField): z.ZodType {
  return getFieldEntry(field.type, field.key).buildValidator(field);
}

/**
 * Compiles a set of field descriptors into a Zod schema over the answers map.
 *
 * Cost is O(number of fields) at compile time and O(number of fields) per
 * parse: each field is visited once to normalize, once to build a validator and
 * once per parse.
 */
export function buildRegistrationSchema(
  fields: readonly RegistrationFieldDescriptor[] | readonly NormalizedField[],
  options: RegistrationSchemaOptions = {},
): RegistrationSchema {
  const { stripInvisible = true, rejectUnknownKeys = true } = options;
  const normalized = normalizeFields(fields as readonly RegistrationFieldDescriptor[]);

  const compiled = normalized.map((field) => ({
    field,
    collectsValue: getFieldEntry(field.type, field.key).renderer.collectsValue,
    validator: buildFieldValidator(field),
  }));
  const known = new Set(normalized.map((field) => field.key));

  return z.unknown().transform((raw, ctx) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      ctx.addIssue({ code: "custom", message: "Answers must be an object", path: [] });
      return z.NEVER;
    }
    const input = raw as Record<string, unknown>;
    const effectiveAnswers = { ...input };
    for (const { field } of compiled) {
      if (effectiveAnswers[field.key] === undefined && field.config.defaultValue !== undefined) {
        effectiveAnswers[field.key] = field.config.defaultValue;
      }
    }

    if (rejectUnknownKeys) {
      for (const key of Object.keys(input)) {
        if (!known.has(key)) {
          ctx.addIssue({ code: "custom", message: `Unknown field "${key}"`, path: [key] });
        }
      }
    }

    const output: RegistrationAnswers = {};

    for (const { field, collectsValue, validator } of compiled) {
      if (!collectsValue) continue;

      const visible = isFieldVisible(field, effectiveAnswers);
      const rawValue = effectiveAnswers[field.key];
      const value = typeof rawValue === "string" ? rawValue.trim() : rawValue;

      if (!visible) {
        if (!stripInvisible && !isEmptyValue(value)) {
          ctx.addIssue({
            code: "custom",
            message: "This field is not applicable",
            path: [field.key],
          });
        }
        continue;
      }

      if (field.type === "player_federation_ids") {
        const result = validator.safeParse(value ?? {});
        if (!result.success) {
          for (const issue of result.error.issues)
            ctx.addIssue({
              code: "custom",
              message: issue.message,
              path: [field.key, ...issue.path],
            });
        } else {
          const ids = result.data as Record<string, FieldValue>;
          if (isFieldRequired(field, effectiveAnswers) && !FEDERATION_IDS.some((key) => ids[key])) {
            ctx.addIssue({
              code: "custom",
              message: `${field.label}: enter at least one identifier`,
              path: [field.key],
            });
          }
          output[field.key] = ids;
        }
        continue;
      }

      if (isEmptyValue(value)) {
        if (isFieldRequired(field, effectiveAnswers)) {
          ctx.addIssue({
            code: "custom",
            message: `${field.label} is required`,
            path: [field.key],
          });
        }
        continue;
      }

      const result = validator.safeParse(value);
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({
            code: "custom",
            message: issue.message,
            path: [field.key, ...issue.path],
          });
        }
        continue;
      }
      output[field.key] = result.data as FieldValue;
    }

    return output;
  }) as unknown as RegistrationSchema;
}

export interface RegistrationValidationIssue {
  path: string;
  message: string;
}

export type RegistrationValidationResult =
  | { ok: true; answers: RegistrationAnswers; issues: readonly [] }
  | { ok: false; answers: null; issues: readonly RegistrationValidationIssue[] };

/** Ergonomic wrapper returning flat, deterministically ordered issues. */
export function validateRegistrationAnswers(
  fields: readonly RegistrationFieldDescriptor[] | readonly NormalizedField[],
  answers: unknown,
  options?: RegistrationSchemaOptions,
): RegistrationValidationResult {
  const result = buildRegistrationSchema(fields, options).safeParse(answers);
  if (result.success) {
    return { ok: true, answers: result.data, issues: [] };
  }
  const issues = result.error.issues
    .map((issue) => ({ path: issue.path.join("."), message: issue.message }))
    .sort((a, b) => a.path.localeCompare(b.path) || a.message.localeCompare(b.message));
  return { ok: false, answers: null, issues };
}
