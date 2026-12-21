// Phase 2.2 — field configuration parsing, validation and condition evaluation.
//
// Pure and deterministic. Malformed configuration throws
// `RegistrationConfigError` rather than degrading silently, because the same
// compiler runs on the server (ADR-0027 §3).

import {
  RegistrationConfigError,
  type FieldCondition,
  type FieldConditionClause,
  type FieldConditionGroup,
  type FieldConfig,
  type FieldOption,
  type RegistrationJson,
} from "./fieldTypes";

const CONDITION_OPERATORS = new Set([
  "equals",
  "not_equals",
  "in",
  "not_in",
  "contains",
  "is_empty",
  "is_not_empty",
  "gt",
  "gte",
  "lt",
  "lte",
]);

const VALUELESS_OPERATORS = new Set(["is_empty", "is_not_empty"]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Keys every field type accepts. */
export const COMMON_CONFIG_KEYS = [
  "placeholder",
  "hidden",
  "visibleWhen",
  "requiredWhen",
  "defaultValue",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireNumber(value: unknown, key: string, fieldKey: string | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RegistrationConfigError(`"${key}" must be a finite number`, fieldKey);
  }
  return value;
}

function requireBoolean(value: unknown, key: string, fieldKey: string | null): boolean {
  if (typeof value !== "boolean") {
    throw new RegistrationConfigError(`"${key}" must be a boolean`, fieldKey);
  }
  return value;
}

function requireString(value: unknown, key: string, fieldKey: string | null): string {
  if (typeof value !== "string") {
    throw new RegistrationConfigError(`"${key}" must be a string`, fieldKey);
  }
  return value;
}

/** Accepts any JSON-serializable value; rejects functions, symbols and cycles. */
function requireJson(value: unknown, key: string, fieldKey: string | null): RegistrationJson {
  try {
    const json = JSON.stringify(value);
    if (json === undefined) throw new Error("not serializable");
    return JSON.parse(json) as RegistrationJson;
  } catch {
    throw new RegistrationConfigError(`"${key}" must be JSON-serializable`, fieldKey);
  }
}

function parseOptions(value: unknown, fieldKey: string | null): FieldOption[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RegistrationConfigError(`"options" must be a non-empty array`, fieldKey);
  }
  const seen = new Set<string>();
  const options: FieldOption[] = [];
  for (const raw of value) {
    if (!isPlainObject(raw)) {
      throw new RegistrationConfigError(`each option must be an object`, fieldKey);
    }
    const optionValue = requireString(raw["value"], "options[].value", fieldKey);
    if (optionValue.length === 0) {
      throw new RegistrationConfigError(`option values must be non-empty`, fieldKey);
    }
    if (seen.has(optionValue)) {
      throw new RegistrationConfigError(`duplicate option value "${optionValue}"`, fieldKey);
    }
    seen.add(optionValue);
    const label =
      raw["label"] === undefined
        ? optionValue
        : requireString(raw["label"], "options[].label", fieldKey);
    const option: FieldOption = { value: optionValue, label };
    if (raw["disabled"] !== undefined) {
      option.disabled = requireBoolean(raw["disabled"], "options[].disabled", fieldKey);
    }
    options.push(option);
  }
  return options;
}

function parseConditionClause(value: unknown, fieldKey: string | null): FieldConditionClause {
  if (!isPlainObject(value)) {
    throw new RegistrationConfigError(`condition clauses must be objects`, fieldKey);
  }
  const field = requireString(value["field"], "condition.field", fieldKey);
  if (field.length === 0) {
    throw new RegistrationConfigError(`condition.field must be non-empty`, fieldKey);
  }
  const operator = requireString(value["operator"], "condition.operator", fieldKey);
  if (!CONDITION_OPERATORS.has(operator)) {
    throw new RegistrationConfigError(`unknown condition operator "${operator}"`, fieldKey);
  }
  const needsValue = !VALUELESS_OPERATORS.has(operator);
  if (needsValue && value["value"] === undefined) {
    throw new RegistrationConfigError(`operator "${operator}" requires a value`, fieldKey);
  }
  if ((operator === "in" || operator === "not_in") && !Array.isArray(value["value"])) {
    throw new RegistrationConfigError(`operator "${operator}" requires an array value`, fieldKey);
  }
  const clause: FieldConditionClause = {
    field,
    operator: operator as FieldConditionClause["operator"],
  };
  if (needsValue) clause.value = value["value"] as RegistrationJson;
  return clause;
}

export function parseCondition(value: unknown, fieldKey: string | null): FieldCondition {
  if (!isPlainObject(value)) {
    throw new RegistrationConfigError(`conditions must be objects`, fieldKey);
  }
  const hasAll = value["all"] !== undefined;
  const hasAny = value["any"] !== undefined;
  if (hasAll || hasAny) {
    const group: FieldConditionGroup = {};
    if (hasAll) {
      if (!Array.isArray(value["all"]) || value["all"].length === 0) {
        throw new RegistrationConfigError(`"all" must be a non-empty array`, fieldKey);
      }
      group.all = value["all"].map((clause) => parseConditionClause(clause, fieldKey));
    }
    if (hasAny) {
      if (!Array.isArray(value["any"]) || value["any"].length === 0) {
        throw new RegistrationConfigError(`"any" must be a non-empty array`, fieldKey);
      }
      group.any = value["any"].map((clause) => parseConditionClause(clause, fieldKey));
    }
    return group;
  }
  return parseConditionClause(value, fieldKey);
}

/**
 * Validates and normalizes a raw config object against the keys the field type
 * supports. Unknown keys are rejected so typos never become silent no-ops.
 */
export function normalizeFieldConfig(
  raw: unknown,
  allowedKeys: readonly string[],
  fieldKey: string | null = null,
): FieldConfig {
  if (raw === undefined || raw === null) return Object.freeze({});
  if (!isPlainObject(raw)) {
    throw new RegistrationConfigError(`config must be an object`, fieldKey);
  }
  const allowed = new Set<string>([...COMMON_CONFIG_KEYS, ...allowedKeys]);
  const out: FieldConfig = {};

  for (const key of Object.keys(raw)) {
    const value = raw[key];
    if (value === undefined) continue;
    if (!allowed.has(key)) {
      throw new RegistrationConfigError(
        `config key "${key}" is not supported by this field type`,
        fieldKey,
      );
    }
    switch (key) {
      case "requiredIds": {
        if (
          !isPlainObject(value) ||
          Object.keys(value).some((id) => !["fide_id", "aicf_id", "ksca_id"].includes(id))
        ) {
          throw new RegistrationConfigError(
            "requiredIds must contain federation ID keys only",
            fieldKey,
          );
        }
        out.requiredIds = {};
        for (const id of ["fide_id", "aicf_id", "ksca_id"] as const) {
          if (value[id] !== undefined)
            out.requiredIds[id] = requireBoolean(value[id], id, fieldKey);
        }
        break;
      }
      case "placeholder":
        out.placeholder = requireString(value, key, fieldKey);
        break;
      case "hidden":
        out.hidden = requireBoolean(value, key, fieldKey);
        break;
      case "defaultValue":
        out.defaultValue = requireJson(value, key, fieldKey);
        break;

      case "mustAccept":
        out.mustAccept = requireBoolean(value, key, fieldKey);
        break;
      case "integer":
        out.integer = requireBoolean(value, key, fieldKey);
        break;
      case "minLength":
      case "maxLength":
      case "minSelections":
      case "maxSelections":
      case "maxSizeBytes": {
        const n = requireNumber(value, key, fieldKey);
        if (!Number.isInteger(n) || n < 0) {
          throw new RegistrationConfigError(`"${key}" must be a non-negative integer`, fieldKey);
        }
        out[key] = n;
        break;
      }
      case "min":
      case "max":
      case "step":
        out[key] = requireNumber(value, key, fieldKey);
        break;
      case "pattern": {
        const pattern = requireString(value, key, fieldKey);
        try {
          new RegExp(pattern);
        } catch {
          throw new RegistrationConfigError(
            `"pattern" is not a valid regular expression`,
            fieldKey,
          );
        }
        out.pattern = pattern;
        break;
      }
      case "minDate":
      case "maxDate": {
        const date = requireString(value, key, fieldKey);
        if (!ISO_DATE.test(date)) {
          throw new RegistrationConfigError(`"${key}" must be an ISO date (YYYY-MM-DD)`, fieldKey);
        }
        out[key] = date;
        break;
      }
      case "options":
        out.options = parseOptions(value, fieldKey);
        break;
      case "allowedExtensions": {
        if (!Array.isArray(value) || value.length === 0) {
          throw new RegistrationConfigError(
            `"allowedExtensions" must be a non-empty array`,
            fieldKey,
          );
        }
        out.allowedExtensions = value.map((ext) => {
          const str = requireString(ext, "allowedExtensions[]", fieldKey).toLowerCase();
          return str.startsWith(".") ? str.slice(1) : str;
        });
        break;
      }
      case "visibleWhen":
        out.visibleWhen = parseCondition(value, fieldKey);
        break;
      case "requiredWhen":
        out.requiredWhen = parseCondition(value, fieldKey);
        break;
      default:
        throw new RegistrationConfigError(`config key "${key}" has no parser`, fieldKey);
    }
  }

  if (out.minLength !== undefined && out.maxLength !== undefined && out.minLength > out.maxLength) {
    throw new RegistrationConfigError(`"minLength" cannot exceed "maxLength"`, fieldKey);
  }
  if (out.min !== undefined && out.max !== undefined && out.min > out.max) {
    throw new RegistrationConfigError(`"min" cannot exceed "max"`, fieldKey);
  }
  if (
    out.minSelections !== undefined &&
    out.maxSelections !== undefined &&
    out.minSelections > out.maxSelections
  ) {
    throw new RegistrationConfigError(`"minSelections" cannot exceed "maxSelections"`, fieldKey);
  }
  if (out.minDate !== undefined && out.maxDate !== undefined && out.minDate > out.maxDate) {
    throw new RegistrationConfigError(`"minDate" cannot exceed "maxDate"`, fieldKey);
  }
  if (out.options && out.maxSelections !== undefined && out.maxSelections > out.options.length) {
    throw new RegistrationConfigError(`"maxSelections" exceeds the number of options`, fieldKey);
  }

  return Object.freeze(out);
}

/** True when a value counts as "not answered". */
export function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function compare(left: unknown, right: unknown): number | null {
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "string" && typeof right === "string") {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  return null;
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length && left.every((item, index) => sameValue(item, right[index]))
    );
  }
  return left === right;
}

function evaluateClause(
  clause: FieldConditionClause,
  values: Readonly<Record<string, unknown>>,
): boolean {
  const actual = values[clause.field];
  switch (clause.operator) {
    case "is_empty":
      return isEmptyValue(actual);
    case "is_not_empty":
      return !isEmptyValue(actual);
    case "equals":
      return sameValue(actual, clause.value);
    case "not_equals":
      return !sameValue(actual, clause.value);
    case "in":
      return (
        Array.isArray(clause.value) &&
        clause.value.some((candidate) => sameValue(actual, candidate))
      );
    case "not_in":
      return (
        Array.isArray(clause.value) &&
        !clause.value.some((candidate) => sameValue(actual, candidate))
      );
    case "contains":
      if (Array.isArray(actual)) return actual.some((item) => sameValue(item, clause.value));
      if (typeof actual === "string" && typeof clause.value === "string")
        return actual.includes(clause.value);
      return false;
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const delta = compare(actual, clause.value);
      if (delta === null) return false;
      if (clause.operator === "gt") return delta > 0;
      if (clause.operator === "gte") return delta >= 0;
      if (clause.operator === "lt") return delta < 0;
      return delta <= 0;
    }
    default:
      return false;
  }
}

export function evaluateCondition(
  condition: FieldCondition | undefined,
  values: Readonly<Record<string, unknown>>,
): boolean {
  if (!condition) return true;
  if ("field" in condition) return evaluateClause(condition, values);
  const allOk = condition.all
    ? condition.all.every((clause) => evaluateClause(clause, values))
    : true;
  const anyOk = condition.any
    ? condition.any.some((clause) => evaluateClause(clause, values))
    : true;
  return allOk && anyOk;
}
