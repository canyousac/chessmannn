import { describe, expect, it } from "vitest";

import {
  FIELD_REGISTRY,
  FIELD_TYPES,
  RegistrationConfigError,
  RESERVED_FIELD_TYPES,
  defaultAnswers,
  fieldTypesWithCapability,
  getFieldEntry,
  isRegisteredFieldType,
  isReservedFieldType,
  normalizeField,
  normalizeFields,
  type RegistrationFieldDescriptor,
} from "@/lib/registration";

const text = (
  overrides: Partial<RegistrationFieldDescriptor> = {},
): RegistrationFieldDescriptor => ({
  key: "nickname",
  label: "Nickname",
  type: "text",
  required: false,
  ...overrides,
});

describe("field registry", () => {
  it("registers every Phase 2.2 field type exactly once", () => {
    const expected = [
      "player_federation_ids",
      "text",
      "textarea",
      "email",
      "phone",
      "number",
      "date",
      "rating",
      "federation",
      "club",
      "select",
      "multiselect",
      "radio",
      "checkbox",
      "boolean",
      "section_header",
      "file",
    ];
    for (const type of expected) expect(isRegisteredFieldType(type)).toBe(true);
    expect(FIELD_TYPES).toHaveLength(expected.length);
    expect(new Set(FIELD_TYPES).size).toBe(FIELD_TYPES.length);
    expect(FIELD_REGISTRY.size).toBe(expected.length);
  });

  it("keeps future field types reserved rather than registered", () => {
    for (const type of RESERVED_FIELD_TYPES) {
      expect(isRegisteredFieldType(type)).toBe(false);
      expect(isReservedFieldType(type)).toBe(true);
      expect(() => getFieldEntry(type)).toThrow(/reserved for a later phase/);
    }
    expect(() => getFieldEntry("wormhole")).toThrow(/unknown field type/);
  });

  it("gives every entry complete registry metadata", () => {
    for (const type of FIELD_TYPES) {
      const entry = getFieldEntry(type);
      expect(entry.type).toBe(type);
      expect(typeof entry.buildValidator).toBe("function");
      expect(entry.defaultValue).not.toBeUndefined();
      expect(entry.renderer.control.length).toBeGreaterThan(0);
      expect(entry.editor.paletteLabel.length).toBeGreaterThan(0);
      expect(typeof entry.capabilities.analytics).toBe("boolean");
      expect(typeof entry.capabilities.searchable).toBe("boolean");
      expect(typeof entry.capabilities.dedupe).toBe("boolean");
      expect(Object.isFrozen(entry)).toBe(true);
    }
  });

  it("exposes capability queries used by search, analytics and dedupe", () => {
    expect(fieldTypesWithCapability("dedupe")).toContain("email");
    expect(fieldTypesWithCapability("dedupe")).not.toContain("textarea");
    expect(fieldTypesWithCapability("searchable")).toContain("text");
    expect(fieldTypesWithCapability("analytics")).toContain("select");
  });

  it("merges default config and freezes the normalized field", () => {
    const field = normalizeField(text());
    expect(field.config.maxLength).toBe(200);
    expect(Object.isFrozen(field)).toBe(true);
    expect(Object.isFrozen(field.config)).toBe(true);
    expect(field.position).toBe(0);
    expect(field.system).toBe(false);
    expect(field.helpText).toBeNull();
  });

  it("rejects malformed descriptors", () => {
    expect(() => normalizeField(text({ key: "Bad Key" }))).toThrow(RegistrationConfigError);
    expect(() => normalizeField(text({ label: "  " }))).toThrow(/label is required/);
    expect(() =>
      normalizeField({
        key: "x_1",
        label: "X",
        type: "text",
      } as unknown as RegistrationFieldDescriptor),
    ).toThrow(/required flag/);
    expect(() => normalizeField(text({ type: "select" }))).toThrow(/requires options/);
    expect(() => normalizeField(text({ type: "section_header", required: true }))).toThrow(
      /cannot be required/,
    );
    expect(() => normalizeField(text({ required: true, config: { hidden: true } }))).toThrow(
      /hidden field cannot be required/,
    );
    expect(() => normalizeField(text({ config: { min: 3 } }))).toThrow(/not supported/);
  });

  it("enforces the reserved system field contract", () => {
    expect(
      normalizeField({ key: "email", label: "Email", type: "email", required: true }).system,
    ).toBe(true);
    expect(() =>
      normalizeField({ key: "email", label: "Email", type: "text", required: true }),
    ).toThrow(/must be of type "email"/);
  });

  it("orders fields by position with a stable tiebreak and rejects duplicates", () => {
    const fields = normalizeFields([
      text({ key: "c", position: 5 }),
      text({ key: "a", position: 1 }),
      text({ key: "b", position: 1 }),
    ]);
    expect(fields.map((field) => field.key)).toEqual(["a", "b", "c"]);
    expect(Object.isFrozen(fields)).toBe(true);
    expect(() => normalizeFields([text({ key: "a" }), text({ key: "a" })])).toThrow(
      /duplicate field key/,
    );
  });

  it("rejects conditions pointing at unknown or self fields", () => {
    expect(() =>
      normalizeFields([
        text({ key: "a", config: { visibleWhen: { field: "ghost", operator: "is_not_empty" } } }),
      ]),
    ).toThrow(/unknown field "ghost"/);
    expect(() =>
      normalizeField(
        text({ key: "a", config: { visibleWhen: { field: "a", operator: "is_not_empty" } } }),
      ),
    ).toThrow(/reference the field itself/);
  });

  it("uses configured defaults in the initial answer map", () => {
    const fields = normalizeFields([
      text({ key: "fide_id", label: "FIDE ID", required: true, config: { defaultValue: "NA" } }),
    ]);
    expect(defaultAnswers(fields)).toEqual({ fide_id: "NA" });
  });

  it("derives blank answers, skipping value-less fields", () => {
    const fields = normalizeFields([
      text({ key: "a" }),
      { key: "heading", label: "Section", type: "section_header", required: false },
      {
        key: "tags",
        label: "Tags",
        type: "multiselect",
        required: false,
        config: { options: [{ value: "x", label: "X" }] },
      },
      { key: "ok", label: "Ok", type: "boolean", required: false },
    ]);
    const answers = defaultAnswers(fields);
    expect(answers).toEqual({ a: "", tags: [], ok: false });
    expect(answers["heading"]).toBeUndefined();
    expect(defaultAnswers(fields)["tags"]).not.toBe(answers["tags"]);
  });

  it("is deterministic for the same input", () => {
    const descriptor = text({ key: "a", config: { minLength: 2 } });
    expect(normalizeField(descriptor)).toEqual(normalizeField(descriptor));
  });
});
