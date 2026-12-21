// Phase 2.3 — pure builder state operations (ADR-0027 §6).
//
// The organizer Registration Form Builder keeps its editing state as an array
// of `BuilderField`s. Every mutation is a pure function here so the UI layer
// owns no domain rules: validation, normalization and schema compilation stay
// in the Phase 2.2 engine (`fieldRegistry`, `fieldConfig`, `validation`).

import {
  FIELD_TYPES,
  defaultAnswers,
  getFieldEntry,
  isRegisteredFieldType,
  isReservedFieldType,
  type FieldEditorMeta,
  type NormalizedField,
} from "./fieldRegistry";
import { normalizeFields } from "./fieldRegistry";
import {
  RegistrationConfigError,
  RESERVED_FIELD_TYPES,
  isSystemFieldKey,
  type FieldConfig,
  type FieldValue,
  type RegistrationFieldDescriptor,
  type RegistrationFieldType,
} from "./fieldTypes";
import {
  buildRegistrationSchema,
  type RegistrationAnswers,
  type RegistrationSchema,
} from "./validation";
import { PHOTO_PRESET, photoFieldConfig } from "./photo";

/** A field while it is being edited. `id` is stable across key/label renames. */
export interface BuilderField {
  id: string;
  key: string;
  label: string;
  type: RegistrationFieldType;
  required: boolean;
  system: boolean;
  helpText: string | null;
  config: FieldConfig;
}

export interface BuilderIssue {
  /** Builder id when the issue could be traced to a field, else null. */
  fieldId: string | null;
  fieldKey: string | null;
  message: string;
}

export interface BuilderValidation {
  ok: boolean;
  issues: readonly BuilderIssue[];
}

export type PaletteGroup = FieldEditorMeta["paletteGroup"] | "custom" | "reserved";

export interface PaletteItem {
  type: string;
  label: string;
  group: PaletteGroup;
  /** Reserved types are listed but cannot be added. */
  reserved: boolean;
}

export const PALETTE_GROUP_ORDER: readonly PaletteGroup[] = [
  "custom",
  "basic",
  "choice",
  "chess",
  "layout",
  "upload",
  "reserved",
];

export const PALETTE_GROUP_LABELS: Readonly<Record<PaletteGroup, string>> = {
  custom: "Custom",
  basic: "Basic",
  choice: "Choice",
  chess: "Chess",
  layout: "Layout",
  upload: "Upload",
  reserved: "Reserved",
};

const RESERVED_LABELS: Readonly<Record<string, string>> = {
  signature: "Signature",
};

/**
 * Reserved types never offered as form fields. Payment screenshots are
 * collected by the payment step whenever the organizer uses UPI QR payments.
 */
export const HIDDEN_RESERVED_TYPES: readonly string[] = ["payment_screenshot"];

const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;
const MAX_KEY_LENGTH = 63;

/** The palette, grouped and ordered; reserved types are included but disabled. */
export function paletteItems(): readonly PaletteItem[] {
  const registered: PaletteItem[] = FIELD_TYPES.map((type) => {
    const entry = getFieldEntry(type);
    return {
      type,
      label: entry.editor.paletteLabel,
      group: entry.editor.paletteGroup,
      reserved: false,
    };
  });
  // Presets are registered types with preconfigured settings.
  const presets: PaletteItem[] = [
    { type: CUSTOM_PRESET, label: "Custom field", group: "custom", reserved: false },
    { type: PHOTO_PRESET, label: "Photo", group: "upload", reserved: false },
  ];
  const reserved: PaletteItem[] = RESERVED_FIELD_TYPES.filter(
    (type) => !HIDDEN_RESERVED_TYPES.includes(type),
  ).map((type) => ({
    type,
    label: RESERVED_LABELS[type] ?? type,
    group: "reserved" as const,
    reserved: true,
  }));
  const all = [...registered, ...presets, ...reserved];
  return PALETTE_GROUP_ORDER.flatMap((group) => all.filter((item) => item.group === group));
}

export function paletteGroups(): readonly { group: PaletteGroup; items: readonly PaletteItem[] }[] {
  const items = paletteItems();
  return PALETTE_GROUP_ORDER.map((group) => ({
    group,
    items: items.filter((item) => item.group === group),
  })).filter((entry) => entry.items.length > 0);
}

/** Derives a valid field key from a human label. */
export function slugifyFieldKey(label: string): string {
  const base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, MAX_KEY_LENGTH);
  if (base.length === 0) return "field";
  return /^[a-z]/.test(base) ? base : `f_${base}`.slice(0, MAX_KEY_LENGTH);
}

export function isValidFieldKey(key: string): boolean {
  return FIELD_KEY_PATTERN.test(key);
}

/** Appends a numeric suffix until the key is unused. */
export function uniqueFieldKey(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const seed = slugifyFieldKey(base);
  if (!used.has(seed)) return seed;
  for (let i = 2; i < 10_000; i++) {
    const suffix = `_${i}`;
    const candidate = `${seed.slice(0, MAX_KEY_LENGTH - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new RegistrationConfigError("could not derive a unique field key");
}

/** Deterministic next builder id: `field_<n>` above every existing numeric id. */
export function nextFieldId(fields: readonly BuilderField[]): string {
  let max = 0;
  for (const field of fields) {
    const match = /^field_(\d+)$/.exec(field.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `field_${max + 1}`;
}

function cloneConfig(config: FieldConfig): FieldConfig {
  return JSON.parse(JSON.stringify(config)) as FieldConfig;
}

/** Builds a new field of `type` with registry defaults applied. */
export function createBuilderField(
  type: string,
  fields: readonly BuilderField[],
  overrides: Partial<Pick<BuilderField, "label" | "key" | "required" | "helpText">> & {
    config?: FieldConfig;
  } = {},
): BuilderField {
  if (type === PHOTO_PRESET) {
    return createBuilderField("file", fields, {
      label: "Photo",
      ...overrides,
      config: { ...photoFieldConfig(), ...(overrides.config ?? {}) },
    });
  }
  if (isReservedFieldType(type)) {
    throw new RegistrationConfigError(`field type "${type}" is reserved for a later phase`);
  }
  if (!isRegisteredFieldType(type)) {
    throw new RegistrationConfigError(`unknown field type "${type}"`);
  }
  const entry = getFieldEntry(type);
  const label = overrides.label ?? entry.editor.paletteLabel;
  const config = cloneConfig({ ...entry.defaultConfig, ...(overrides.config ?? {}) });
  if (
    entry.editor.requiresOptions &&
    (config.options === undefined || config.options.length === 0)
  ) {
    config.options = [
      { value: "option_1", label: "Option 1" },
      { value: "option_2", label: "Option 2" },
    ];
  }
  const key = overrides.key
    ? uniqueFieldKey(
        overrides.key,
        fields.map((f) => f.key),
      )
    : uniqueFieldKey(
        label,
        fields.map((f) => f.key),
      );
  return {
    id: nextFieldId(fields),
    key,
    label,
    type: entry.type,
    required: entry.editor.supportsRequired ? (overrides.required ?? false) : false,
    system: isSystemFieldKey(key),
    helpText: overrides.helpText ?? null,
    config,
  };
}

export interface AddFieldResult {
  fields: readonly BuilderField[];
  added: BuilderField;
}

/** Inserts a new field, at `atIndex` when given, otherwise appended. */
export function addField(
  fields: readonly BuilderField[],
  type: string,
  atIndex?: number,
): AddFieldResult {
  const added = createBuilderField(type, fields);
  const next = [...fields];
  const index = atIndex === undefined ? next.length : clampIndex(atIndex, next.length);
  next.splice(index, 0, added);
  return { fields: next, added };
}

/** Palette id of the organizer-named custom field. */
export const CUSTOM_PRESET = "custom";

/** Answer types an organizer can pick for a custom field (every addable type). */
export const CUSTOM_FIELD_TYPES: readonly { type: string; label: string; hasChoices?: boolean }[] =
  [
    { type: "text", label: "Short text" },
    { type: "textarea", label: "Long text" },
    { type: "number", label: "Number" },
    { type: "email", label: "Email" },
    { type: "phone", label: "Phone" },
    { type: "date", label: "Date" },
    { type: "select", label: "Dropdown", hasChoices: true },
    { type: "radio", label: "Single choice", hasChoices: true },
    { type: "multiselect", label: "Multiple choice", hasChoices: true },
    { type: "checkbox", label: "Checkbox" },
    { type: "boolean", label: "Yes / No" },
    { type: "rating", label: "Rating" },
    { type: "federation", label: "Federation" },
    { type: "club", label: "Club" },
    { type: "file", label: "File upload" },
    { type: PHOTO_PRESET, label: "Photo" },
  ];

export interface CustomFieldInput {
  label: string;
  /** A registered field type, or the Photo preset. */
  type: string;
  required: boolean;
}

/**
 * Adds a field the organizer names themselves (e.g. "School name"). The key is
 * derived from the name, so answers stay readable in exports.
 */
export function addCustomField(
  fields: readonly BuilderField[],
  input: CustomFieldInput,
): AddFieldResult {
  const label = input.label.trim();
  if (label === "") throw new RegistrationConfigError("Enter a name for the field");
  if (!CUSTOM_FIELD_TYPES.some((option) => option.type === input.type)) {
    throw new RegistrationConfigError(`field type "${input.type}" is not a custom field type`);
  }
  const added = createBuilderField(input.type, fields, { label, required: input.required });
  return { fields: [...fields, added], added };
}

/** Copies a field (new id + key, `label (copy)`) directly below the original. */
export function duplicateField(fields: readonly BuilderField[], id: string): AddFieldResult {
  const index = fields.findIndex((field) => field.id === id);
  if (index === -1) return { fields, added: fields[0] as BuilderField };
  const source = fields[index] as BuilderField;
  const added: BuilderField = {
    ...source,
    id: nextFieldId(fields),
    key: uniqueFieldKey(
      source.key,
      fields.map((f) => f.key),
    ),
    label: `${source.label} (copy)`,
    system: false,
    config: cloneConfig(source.config),
  };
  const next = [...fields];
  next.splice(index + 1, 0, added);
  return { fields: next, added };
}

export function canDeleteField(field: BuilderField): boolean {
  // `full_name` (write path) and `email` (mandatory for every registration) are protected.
  return field.key !== "full_name" && field.key !== "email";
}

/** Removes a field. The protected `full_name` field is returned unchanged. */
export function removeField(fields: readonly BuilderField[], id: string): readonly BuilderField[] {
  const target = fields.find((field) => field.id === id);
  if (!target || !canDeleteField(target)) return fields;
  return fields.filter((field) => field.id !== id);
}

function clampIndex(index: number, length: number): number {
  if (index < 0) return 0;
  if (index > length) return length;
  return index;
}

/** Moves the field at `fromIndex` so it lands at `toIndex`. */
export function reorderFields(
  fields: readonly BuilderField[],
  fromIndex: number,
  toIndex: number,
): readonly BuilderField[] {
  if (fromIndex === toIndex) return fields;
  if (fromIndex < 0 || fromIndex >= fields.length) return fields;
  const next = [...fields];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return fields;
  next.splice(clampIndex(toIndex, next.length), 0, moved);
  return next;
}

/** Moves a field by `delta` positions (`-1` up, `+1` down). */
export function moveField(
  fields: readonly BuilderField[],
  id: string,
  delta: number,
): readonly BuilderField[] {
  const index = fields.findIndex((field) => field.id === id);
  if (index === -1) return fields;
  const target = index + delta;
  if (target < 0 || target >= fields.length) return fields;
  return reorderFields(fields, index, target);
}

export type FieldPatch = Partial<Pick<BuilderField, "label" | "required" | "helpText">>;

/** Applies a label/required/help-text patch. */
export function updateField(
  fields: readonly BuilderField[],
  id: string,
  patch: FieldPatch,
): readonly BuilderField[] {
  return fields.map((field) => {
    if (field.id !== id) return field;
    const entry = getFieldEntry(field.type, field.key);
    const next: BuilderField = { ...field, ...patch };
    if (!entry.editor.supportsRequired) next.required = false;
    if (next.config.hidden) next.required = false;
    return next;
  });
}

/** Renames a field key, keeping uniqueness and the engine key pattern. */
export function renameFieldKey(
  fields: readonly BuilderField[],
  id: string,
  rawKey: string,
): readonly BuilderField[] {
  const target = fields.find((field) => field.id === id);
  if (!target || target.system) return fields;
  const key = rawKey.trim();
  if (!isValidFieldKey(key)) return fields;
  if (fields.some((field) => field.id !== id && field.key === key)) return fields;
  const previous = target.key;
  return fields.map((field) => {
    if (field.id === id) return { ...field, key, system: isSystemFieldKey(key) };
    return { ...field, config: retargetConditions(field.config, previous, key) };
  });
}

function retargetConditions(config: FieldConfig, from: string, to: string): FieldConfig {
  const swap = (condition: FieldConfig["visibleWhen"]): FieldConfig["visibleWhen"] => {
    if (!condition) return condition;
    const json = JSON.stringify(condition).replace(
      new RegExp(`"field":"${from}"`, "g"),
      `"field":"${to}"`,
    );
    return JSON.parse(json) as FieldConfig["visibleWhen"];
  };
  const next: FieldConfig = { ...config };
  if (next.visibleWhen) next.visibleWhen = swap(next.visibleWhen);
  if (next.requiredWhen) next.requiredWhen = swap(next.requiredWhen);
  return next;
}

/**
 * Merges a config patch. `undefined` values delete the key so the properties
 * panel can clear a constraint without leaving `undefined` in stored JSON.
 */
export function updateFieldConfig(
  fields: readonly BuilderField[],
  id: string,
  patch: Partial<FieldConfig>,
): readonly BuilderField[] {
  return fields.map((field) => {
    if (field.id !== id) return field;
    const config: Record<string, unknown> = { ...field.config };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete config[key];
      else config[key] = value;
    }
    const next: BuilderField = { ...field, config: config as FieldConfig };
    if (next.config.hidden) next.required = false;
    return next;
  });
}

/** Config keys the properties panel exposes for a field type. */
export function editableConfigKeys(type: RegistrationFieldType): readonly string[] {
  return getFieldEntry(type).editor.editableKeys;
}

/** Builder fields → engine descriptors, with `position` normalized to order. */
export function toDescriptors(
  fields: readonly BuilderField[],
): readonly RegistrationFieldDescriptor[] {
  return fields.map((field, index) => ({
    key: field.key,
    label: field.label,
    type: field.type,
    required: field.required,
    system: field.system,
    helpText: field.helpText,
    position: index,
    config: field.config,
  }));
}

/** Persisted rows → builder fields, ordered by `position`. */
export function fromDescriptors(
  descriptors: readonly RegistrationFieldDescriptor[],
): readonly BuilderField[] {
  return [...descriptors]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((descriptor, index) => ({
      id: `field_${index + 1}`,
      key: descriptor.key,
      label: descriptor.label,
      type: descriptor.type,
      required: descriptor.required,
      system: descriptor.system ?? isSystemFieldKey(descriptor.key),
      helpText: descriptor.helpText ?? null,
      config: cloneConfig(descriptor.config ?? {}),
    }));
}

function issueFor(fields: readonly BuilderField[], error: RegistrationConfigError): BuilderIssue {
  const match = error.fieldKey ? fields.find((field) => field.key === error.fieldKey) : undefined;
  return {
    fieldId: match?.id ?? null,
    fieldKey: error.fieldKey,
    message: error.message,
  };
}

/**
 * Full pre-publish validation: engine normalization plus builder-level rules
 * (non-empty form, at least one answerable field, resolvable condition targets).
 */
export function validateBuilderForm(fields: readonly BuilderField[]): BuilderValidation {
  const issues: BuilderIssue[] = [];

  if (fields.length === 0) {
    issues.push({ fieldId: null, fieldKey: null, message: "Add at least one field to publish" });
  }

  for (const field of fields) {
    if (field.label.trim().length === 0) {
      issues.push({ fieldId: field.id, fieldKey: field.key, message: "Label is required" });
    }
    if (!isValidFieldKey(field.key)) {
      issues.push({
        fieldId: field.id,
        fieldKey: field.key,
        message: "Field key must be lowercase letters, digits and underscores",
      });
    }
    const duplicate = fields.filter((other) => other.key === field.key).length > 1;
    if (duplicate) {
      issues.push({
        fieldId: field.id,
        fieldKey: field.key,
        message: `Duplicate field key "${field.key}"`,
      });
    }
  }

  let normalized: readonly NormalizedField[] = [];
  try {
    normalized = normalizeFields(toDescriptors(fields));
  } catch (error) {
    if (error instanceof RegistrationConfigError) issues.push(issueFor(fields, error));
    else issues.push({ fieldId: null, fieldKey: null, message: String(error) });
    return { ok: false, issues: dedupeIssues(issues) };
  }

  const collecting = normalized.filter(
    (field) => getFieldEntry(field.type, field.key).renderer.collectsValue,
  );
  if (normalized.length > 0 && collecting.length === 0) {
    issues.push({
      fieldId: null,
      fieldKey: null,
      message: "A form needs at least one field that collects an answer",
    });
  }

  try {
    buildRegistrationSchema(normalized);
  } catch (error) {
    if (error instanceof RegistrationConfigError) issues.push(issueFor(fields, error));
    else issues.push({ fieldId: null, fieldKey: null, message: String(error) });
  }

  return { ok: issues.length === 0, issues: dedupeIssues(issues) };
}

function dedupeIssues(issues: readonly BuilderIssue[]): readonly BuilderIssue[] {
  const seen = new Set<string>();
  const out: BuilderIssue[] = [];
  for (const issue of issues) {
    const token = `${issue.fieldId ?? ""}|${issue.message}`;
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(issue);
  }
  return out;
}

export interface CompileResult {
  schema: RegistrationSchema | null;
  fields: readonly NormalizedField[];
  issues: readonly BuilderIssue[];
}

/** Compiles the current draft, returning issues instead of throwing. */
export function compileBuilderForm(fields: readonly BuilderField[]): CompileResult {
  try {
    const normalized = normalizeFields(toDescriptors(fields));
    return { schema: buildRegistrationSchema(normalized), fields: normalized, issues: [] };
  } catch (error) {
    const issue =
      error instanceof RegistrationConfigError
        ? issueFor(fields, error)
        : { fieldId: null, fieldKey: null, message: String(error) };
    return { schema: null, fields: [], issues: [issue] };
  }
}

/**
 * Initial answers for the preview / public form: registry defaults overridden
 * by the organizer-configured `defaultValue`.
 */
export function builderDefaultAnswers(fields: readonly NormalizedField[]): RegistrationAnswers {
  return { ...defaultAnswers(fields) };
}
