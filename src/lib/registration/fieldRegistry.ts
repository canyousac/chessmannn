// Phase 2.2 — the registry-driven field model (ADR-0027 §2).
//
// Adding a field type means adding one entry to `FIELD_REGISTRY`. Nothing else
// in the registration stack switches on field type: the validation compiler,
// the (future) builder editor and the (future) public renderer all read their
// behaviour from here.

import { z } from "zod";
import { federationIdsSchema } from "./federationIds";

import { normalizeFieldConfig } from "./fieldConfig";
import { INDIAN_MOBILE, PHONE_VALIDATION_MESSAGE } from "./phone";
import {
  RegistrationConfigError,
  RESERVED_FIELD_TYPES,
  SYSTEM_FIELD_TYPES,
  isSystemFieldKey,
  type FieldConfig,
  type FieldValue,
  type RegistrationFieldDescriptor,
  type RegistrationFieldType,
} from "./fieldTypes";

/** How the (future) public form renders a field. */
export interface FieldRendererMeta {
  /** Logical control name; the renderer maps it to a component. */
  control:
    | "input"
    | "federation_ids"
    | "textarea"
    | "number"
    | "date"
    | "select"
    | "multiselect"
    | "radio"
    | "checkbox"
    | "switch"
    | "rating"
    | "combobox"
    | "file"
    | "heading";
  /** HTML input type when `control` is `input`/`number`/`date`. */
  inputType?: "text" | "email" | "tel" | "number" | "date";
  autoComplete?: string;
  /** Section headers collect no answer. */
  collectsValue: boolean;
}

/** How the (future) organizer builder edits a field. */
export interface FieldEditorMeta {
  /** Human label in the field palette. */
  paletteLabel: string;
  paletteGroup: "basic" | "choice" | "chess" | "layout" | "upload";
  /** Config keys the builder exposes as controls. */
  editableKeys: readonly string[];
  requiresOptions: boolean;
  supportsRequired: boolean;
}

export interface FieldCapabilities {
  /** Eligible for aggregate charts / breakdowns. */
  analytics: boolean;
  /** Eligible for organizer free-text search. */
  searchable: boolean;
  /** May contribute to duplicate detection scoring. */
  dedupe: boolean;
}

/** A descriptor with its config validated and frozen. */
export interface NormalizedField {
  key: string;
  label: string;
  type: RegistrationFieldType;
  required: boolean;
  system: boolean;
  helpText: string | null;
  position: number;
  config: FieldConfig;
}

export interface FieldRegistryEntry {
  type: RegistrationFieldType;
  /** Config keys this type honours, beyond the common ones. */
  configKeys: readonly string[];
  defaultConfig: FieldConfig;
  defaultValue: FieldValue;
  /**
   * Validator for a *present, non-empty* value. Required-ness, visibility and
   * conditional requirement are applied by the compiler, not here, so the same
   * builder is reusable for optional fields.
   */
  buildValidator: (field: NormalizedField) => z.ZodType;
  renderer: FieldRendererMeta;
  editor: FieldEditorMeta;
  capabilities: FieldCapabilities;
}

const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const FEDERATION = /^[A-Za-z]{3}$/;

function textValidator(field: NormalizedField): z.ZodType {
  let schema = z.string();
  const { minLength, maxLength, pattern } = field.config;
  if (minLength !== undefined)
    schema = schema.min(minLength, `Must be at least ${minLength} characters`);
  if (maxLength !== undefined)
    schema = schema.max(maxLength, `Must be at most ${maxLength} characters`);
  if (pattern !== undefined) schema = schema.regex(new RegExp(pattern), `Invalid ${field.label}`);
  return schema;
}

function numericValidator(field: NormalizedField, fallbackInteger: boolean): z.ZodType {
  let schema = z.number().refine((value) => Number.isFinite(value), "Must be a number");
  const { min, max, integer } = field.config;
  if (integer ?? fallbackInteger) {
    schema = schema.refine((value) => Number.isInteger(value), "Must be a whole number");
  }
  if (min !== undefined) schema = schema.refine((value) => value >= min, `Must be at least ${min}`);
  if (max !== undefined) schema = schema.refine((value) => value <= max, `Must be at most ${max}`);
  return schema;
}

function optionValues(field: NormalizedField): string[] {
  const options = field.config.options;
  if (!options || options.length === 0) {
    throw new RegistrationConfigError(`field type "${field.type}" requires options`, field.key);
  }
  return options.map((option) => option.value);
}

function singleChoiceValidator(field: NormalizedField): z.ZodType {
  const values = optionValues(field);
  return z.string().refine((value) => values.includes(value), "Not an allowed option");
}

function dateValidator(field: NormalizedField): z.ZodType {
  const { minDate, maxDate } = field.config;
  let schema = z
    .string()
    .regex(ISO_DATE, "Must be a date (YYYY-MM-DD)")
    .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Not a real date");
  if (minDate !== undefined)
    schema = schema.refine((value) => value >= minDate, `Must be on or after ${minDate}`);
  if (maxDate !== undefined)
    schema = schema.refine((value) => value <= maxDate, `Must be on or before ${maxDate}`);
  return schema;
}

const TEXT_KEYS = ["minLength", "maxLength", "pattern"] as const;
const NUMBER_KEYS = ["min", "max", "step", "integer"] as const;
const CHOICE_KEYS = ["options"] as const;

const ENTRIES: readonly FieldRegistryEntry[] = [
  {
    type: "player_federation_ids",
    configKeys: ["requiredIds"],
    defaultConfig: {},
    defaultValue: {},
    buildValidator: (field) => federationIdsSchema(field.config.requiredIds),
    renderer: { control: "federation_ids", collectsValue: true },
    editor: {
      paletteLabel: "Player Federation IDs",
      paletteGroup: "chess",
      editableKeys: ["requiredIds"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: false, searchable: true, dedupe: false },
  },
  {
    type: "text",
    configKeys: TEXT_KEYS,
    defaultConfig: { maxLength: 200 },
    defaultValue: "",
    buildValidator: textValidator,
    renderer: { control: "input", inputType: "text", collectsValue: true },
    editor: {
      paletteLabel: "Short text",
      paletteGroup: "basic",
      editableKeys: [...TEXT_KEYS, "placeholder"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: false, searchable: true, dedupe: false },
  },
  {
    type: "textarea",
    configKeys: TEXT_KEYS,
    defaultConfig: { maxLength: 2000 },
    defaultValue: "",
    buildValidator: textValidator,
    renderer: { control: "textarea", collectsValue: true },
    editor: {
      paletteLabel: "Long text",
      paletteGroup: "basic",
      editableKeys: [...TEXT_KEYS, "placeholder"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: false, searchable: true, dedupe: false },
  },
  {
    type: "email",
    configKeys: ["maxLength"],
    defaultConfig: { maxLength: 320 },
    defaultValue: "",
    buildValidator: (field) => {
      let schema = z.string().regex(EMAIL, "Enter a valid email address");
      if (field.config.maxLength !== undefined) schema = schema.max(field.config.maxLength);
      return schema;
    },
    renderer: { control: "input", inputType: "email", autoComplete: "email", collectsValue: true },
    editor: {
      paletteLabel: "Email",
      paletteGroup: "basic",
      editableKeys: ["placeholder"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: false, searchable: true, dedupe: true },
  },
  {
    type: "phone",
    configKeys: ["pattern", "maxLength"],
    defaultConfig: {},
    defaultValue: "",
    buildValidator: (field) => {
      // Default: Indian mobile, 10 digits starting 6-9 (the renderer shows the
      // "+91" prefix and stores only the national number). An organizer-set
      // custom pattern still overrides.
      if (field.config.pattern) {
        return z.string().regex(new RegExp(field.config.pattern), "Enter a valid phone number");
      }
      return z.string().regex(INDIAN_MOBILE, PHONE_VALIDATION_MESSAGE);
    },
    renderer: { control: "input", inputType: "tel", autoComplete: "tel", collectsValue: true },
    editor: {
      paletteLabel: "Phone",
      paletteGroup: "basic",
      editableKeys: ["placeholder", "pattern"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: false, searchable: true, dedupe: true },
  },
  {
    type: "number",
    configKeys: NUMBER_KEYS,
    defaultConfig: {},
    defaultValue: null,
    buildValidator: (field) => numericValidator(field, false),
    renderer: { control: "number", inputType: "number", collectsValue: true },
    editor: {
      paletteLabel: "Number",
      paletteGroup: "basic",
      editableKeys: [...NUMBER_KEYS, "placeholder"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: false, dedupe: false },
  },
  {
    type: "date",
    configKeys: ["minDate", "maxDate"],
    defaultConfig: {},
    defaultValue: null,
    buildValidator: dateValidator,
    renderer: { control: "date", inputType: "date", collectsValue: true },
    editor: {
      paletteLabel: "Date",
      paletteGroup: "basic",
      editableKeys: ["minDate", "maxDate"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: false, dedupe: true },
  },
  {
    type: "rating",
    configKeys: NUMBER_KEYS,
    defaultConfig: { min: 0, max: 3500, integer: true },
    defaultValue: null,
    buildValidator: (field) => numericValidator(field, true),
    renderer: { control: "rating", inputType: "number", collectsValue: true },
    editor: {
      paletteLabel: "Rating",
      paletteGroup: "chess",
      editableKeys: ["min", "max"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: false, dedupe: true },
  },
  {
    type: "federation",
    configKeys: CHOICE_KEYS,
    defaultConfig: {},
    defaultValue: null,
    buildValidator: (field) => {
      const options = field.config.options;
      if (options && options.length > 0) return singleChoiceValidator(field);
      return z
        .string()
        .regex(FEDERATION, "Use a three-letter federation code")
        .transform((value) => value.toUpperCase());
    },
    renderer: { control: "combobox", collectsValue: true },
    editor: {
      paletteLabel: "Federation",
      paletteGroup: "chess",
      editableKeys: ["options"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: true, dedupe: true },
  },
  {
    type: "club",
    configKeys: [...CHOICE_KEYS, "maxLength"],
    defaultConfig: { maxLength: 120 },
    defaultValue: null,
    buildValidator: (field) => {
      const options = field.config.options;
      if (options && options.length > 0) return singleChoiceValidator(field);
      return textValidator(field);
    },
    renderer: { control: "combobox", collectsValue: true },
    editor: {
      paletteLabel: "Club",
      paletteGroup: "chess",
      editableKeys: ["options", "maxLength"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: true, dedupe: true },
  },
  {
    type: "select",
    configKeys: CHOICE_KEYS,
    defaultConfig: {},
    defaultValue: null,
    buildValidator: singleChoiceValidator,
    renderer: { control: "select", collectsValue: true },
    editor: {
      paletteLabel: "Dropdown",
      paletteGroup: "choice",
      editableKeys: ["options"],
      requiresOptions: true,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: false, dedupe: false },
  },
  {
    type: "radio",
    configKeys: CHOICE_KEYS,
    defaultConfig: {},
    defaultValue: null,
    buildValidator: singleChoiceValidator,
    renderer: { control: "radio", collectsValue: true },
    editor: {
      paletteLabel: "Single choice",
      paletteGroup: "choice",
      editableKeys: ["options"],
      requiresOptions: true,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: false, dedupe: false },
  },
  {
    type: "multiselect",
    configKeys: [...CHOICE_KEYS, "minSelections", "maxSelections"],
    defaultConfig: {},
    defaultValue: [],
    buildValidator: (field) => {
      const values = optionValues(field);
      const { minSelections, maxSelections } = field.config;
      let schema = z
        .array(z.string())
        .refine(
          (list) => list.every((item) => values.includes(item)),
          "Contains a value that is not an option",
        )
        .refine(
          (list) => new Set(list).size === list.length,
          "Duplicate selections are not allowed",
        );
      if (minSelections !== undefined) {
        schema = schema.refine(
          (list) => list.length >= minSelections,
          `Select at least ${minSelections}`,
        );
      }
      if (maxSelections !== undefined) {
        schema = schema.refine(
          (list) => list.length <= maxSelections,
          `Select at most ${maxSelections}`,
        );
      }
      return schema;
    },
    renderer: { control: "multiselect", collectsValue: true },
    editor: {
      paletteLabel: "Multiple choice",
      paletteGroup: "choice",
      editableKeys: ["options", "minSelections", "maxSelections"],
      requiresOptions: true,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: false, dedupe: false },
  },
  {
    type: "checkbox",
    configKeys: ["mustAccept"],
    defaultConfig: {},
    defaultValue: false,
    buildValidator: (field) =>
      field.config.mustAccept
        ? z.boolean().refine((value) => value === true, "This must be accepted")
        : z.boolean(),
    renderer: { control: "checkbox", collectsValue: true },
    editor: {
      paletteLabel: "Checkbox",
      paletteGroup: "choice",
      editableKeys: ["mustAccept"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: false, dedupe: false },
  },
  {
    type: "boolean",
    configKeys: [],
    defaultConfig: {},
    defaultValue: false,
    buildValidator: () => z.boolean(),
    renderer: { control: "switch", collectsValue: true },
    editor: {
      paletteLabel: "Yes / No",
      paletteGroup: "choice",
      editableKeys: [],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: true, searchable: false, dedupe: false },
  },
  {
    type: "section_header",
    configKeys: [],
    defaultConfig: {},
    defaultValue: null,
    buildValidator: () => z.undefined(),
    renderer: { control: "heading", collectsValue: false },
    editor: {
      paletteLabel: "Section header",
      paletteGroup: "layout",
      editableKeys: [],
      requiresOptions: false,
      supportsRequired: false,
    },
    capabilities: { analytics: false, searchable: false, dedupe: false },
  },
  {
    type: "file",
    configKeys: ["allowedExtensions", "maxSizeBytes"],
    defaultConfig: { maxSizeBytes: 5 * 1024 * 1024 },
    defaultValue: null,
    buildValidator: (field) => {
      const { allowedExtensions, maxSizeBytes } = field.config;
      let schema = z.object({
        path: z.string().min(1, "Missing file path"),
        name: z.string().min(1, "Missing file name"),
        size: z.number().int().nonnegative(),
        mimeType: z.string().min(1).optional(),
      });
      if (allowedExtensions) {
        schema = schema.refine(
          (value) => {
            const dot = value.name.lastIndexOf(".");
            const ext = dot === -1 ? "" : value.name.slice(dot + 1).toLowerCase();
            return allowedExtensions.includes(ext);
          },
          `Allowed file types: ${allowedExtensions.join(", ")}`,
        ) as unknown as typeof schema;
      }
      if (maxSizeBytes !== undefined) {
        schema = schema.refine(
          (value) => value.size <= maxSizeBytes,
          `File must be ${maxSizeBytes} bytes or smaller`,
        ) as unknown as typeof schema;
      }
      return schema;
    },
    renderer: { control: "file", collectsValue: true },
    editor: {
      paletteLabel: "File upload",
      paletteGroup: "upload",
      editableKeys: ["allowedExtensions", "maxSizeBytes"],
      requiresOptions: false,
      supportsRequired: true,
    },
    capabilities: { analytics: false, searchable: false, dedupe: false },
  },
];

const REGISTRY = new Map<RegistrationFieldType, FieldRegistryEntry>(
  ENTRIES.map((entry) => [entry.type, Object.freeze(entry)]),
);

/** All registered field types, in palette order. */
export const FIELD_TYPES: readonly RegistrationFieldType[] = Object.freeze(
  ENTRIES.map((entry) => entry.type),
);

export const FIELD_REGISTRY: ReadonlyMap<RegistrationFieldType, FieldRegistryEntry> = REGISTRY;

export function isRegisteredFieldType(type: string): type is RegistrationFieldType {
  return REGISTRY.has(type as RegistrationFieldType);
}

export function isReservedFieldType(type: string): boolean {
  return (RESERVED_FIELD_TYPES as readonly string[]).includes(type);
}

export function getFieldEntry(type: string, fieldKey: string | null = null): FieldRegistryEntry {
  const entry = REGISTRY.get(type as RegistrationFieldType);
  if (!entry) {
    if (isReservedFieldType(type)) {
      throw new RegistrationConfigError(
        `field type "${type}" is reserved for a later phase`,
        fieldKey,
      );
    }
    throw new RegistrationConfigError(`unknown field type "${type}"`, fieldKey);
  }
  return entry;
}

/** Types with a given capability, useful for analytics/search/dedupe planning. */
export function fieldTypesWithCapability(
  capability: keyof FieldCapabilities,
): readonly RegistrationFieldType[] {
  return ENTRIES.filter((entry) => entry.capabilities[capability]).map((entry) => entry.type);
}

/** Validates a descriptor and freezes its normalized form. */
export function normalizeField(
  descriptor: RegistrationFieldDescriptor,
  index = 0,
): NormalizedField {
  if (typeof descriptor !== "object" || descriptor === null) {
    throw new RegistrationConfigError("field descriptor must be an object");
  }
  const key = descriptor.key;
  if (typeof key !== "string" || !FIELD_KEY_PATTERN.test(key)) {
    throw new RegistrationConfigError(
      `field key must match ${FIELD_KEY_PATTERN.source}`,
      typeof key === "string" ? key : null,
    );
  }
  const entry = getFieldEntry(descriptor.type, key);
  if (typeof descriptor.label !== "string" || descriptor.label.trim().length === 0) {
    throw new RegistrationConfigError("field label is required", key);
  }
  if (typeof descriptor.required !== "boolean") {
    throw new RegistrationConfigError("field required flag must be a boolean", key);
  }
  if (isSystemFieldKey(key) && SYSTEM_FIELD_TYPES[key] !== descriptor.type) {
    throw new RegistrationConfigError(
      `reserved system field "${key}" must be of type "${SYSTEM_FIELD_TYPES[key]}"`,
      key,
    );
  }

  const config = normalizeFieldConfig(
    { ...entry.defaultConfig, ...(descriptor.config ?? {}) },
    entry.configKeys,
    key,
  );

  if (
    entry.editor.requiresOptions &&
    (config.options === undefined || config.options.length === 0)
  ) {
    throw new RegistrationConfigError(`field type "${entry.type}" requires options`, key);
  }
  if (!entry.renderer.collectsValue && descriptor.required) {
    throw new RegistrationConfigError(`field type "${entry.type}" cannot be required`, key);
  }
  if (config.hidden && descriptor.required) {
    throw new RegistrationConfigError("a hidden field cannot be required", key);
  }
  if (config.visibleWhen && "field" in config.visibleWhen && config.visibleWhen.field === key) {
    throw new RegistrationConfigError("visibleWhen cannot reference the field itself", key);
  }

  return Object.freeze({
    key,
    label: descriptor.label,
    type: entry.type,
    required: descriptor.required,
    system: descriptor.system ?? isSystemFieldKey(key),
    helpText: descriptor.helpText ?? null,
    position: descriptor.position ?? index,
    config,
  });
}

/**
 * Normalizes a whole form: unique keys, resolvable conditions, stable ordering
 * by `position` then declaration order.
 */
export function normalizeFields(
  descriptors: readonly RegistrationFieldDescriptor[],
): readonly NormalizedField[] {
  if (!Array.isArray(descriptors)) {
    throw new RegistrationConfigError("fields must be an array");
  }
  const fields = descriptors.map((descriptor, index) => normalizeField(descriptor, index));

  const seen = new Set<string>();
  for (const field of fields) {
    if (seen.has(field.key)) {
      throw new RegistrationConfigError("duplicate field key", field.key);
    }
    seen.add(field.key);
  }
  for (const field of fields) {
    for (const condition of [field.config.visibleWhen, field.config.requiredWhen]) {
      if (!condition) continue;
      const clauses =
        "field" in condition ? [condition] : [...(condition.all ?? []), ...(condition.any ?? [])];
      for (const clause of clauses) {
        if (!seen.has(clause.field)) {
          throw new RegistrationConfigError(
            `condition references unknown field "${clause.field}"`,
            field.key,
          );
        }
      }
    }
  }

  const ordered = fields
    .map((field, index) => ({ field, index }))
    .sort((a, b) => a.field.position - b.field.position || a.index - b.index)
    .map((item) => item.field);

  return Object.freeze(ordered);
}

/** The initial answer set: configured defaults override each field type's registry default. */
export function defaultAnswers(
  fields: readonly NormalizedField[],
): Readonly<Record<string, FieldValue>> {
  const answers: Record<string, FieldValue> = {};
  for (const field of fields) {
    const entry = getFieldEntry(field.type, field.key);
    if (!entry.renderer.collectsValue) continue;
    const configured = field.config.defaultValue;
    const value = configured !== undefined ? (configured as FieldValue) : entry.defaultValue;
    answers[field.key] = Array.isArray(value) ? [...value] : value;
  }
  return answers;
}
