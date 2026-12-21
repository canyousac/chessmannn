import { describe, expect, it } from "vitest";

import {
  RegistrationConfigError,
  buildRegistrationSchema,
  evaluateCondition,
  isEmptyValue,
  isFieldRequired,
  isFieldVisible,
  normalizeFieldConfig,
  normalizeFields,
  validateRegistrationAnswers,
  visibleFields,
  type RegistrationFieldDescriptor,
} from "@/lib/registration";

const FORM: RegistrationFieldDescriptor[] = [
  {
    key: "full_name",
    label: "Full name",
    type: "text",
    required: true,
    config: { minLength: 2, maxLength: 60 },
  },
  { key: "email", label: "Email", type: "email", required: true },
  { key: "phone", label: "Phone", type: "phone", required: false },
  {
    key: "dob",
    label: "Date of birth",
    type: "date",
    required: false,
    config: { minDate: "1900-01-01", maxDate: "2030-12-31" },
  },
  { key: "rating", label: "Rating", type: "rating", required: false },
  { key: "federation", label: "Federation", type: "federation", required: false },
  {
    key: "section",
    label: "Section",
    type: "select",
    required: true,
    config: {
      options: [
        { value: "open", label: "Open" },
        { value: "u12", label: "U12" },
      ],
    },
  },
  {
    key: "guardian_name",
    label: "Guardian name",
    type: "text",
    required: false,
    config: { requiredWhen: { field: "section", operator: "equals", value: "u12" } },
  },
  {
    key: "extras",
    label: "Extras",
    type: "multiselect",
    required: false,
    config: {
      options: [
        { value: "lunch", label: "Lunch" },
        { value: "tshirt", label: "T-shirt" },
      ],
      maxSelections: 2,
    },
  },
  {
    key: "tshirt_size",
    label: "T-shirt size",
    type: "radio",
    required: false,
    config: {
      options: [
        { value: "s", label: "S" },
        { value: "m", label: "M" },
      ],
      visibleWhen: { field: "extras", operator: "contains", value: "tshirt" },
    },
  },
  { key: "terms", label: "Terms", type: "checkbox", required: true, config: { mustAccept: true } },
  { key: "notes", label: "Notes", type: "textarea", required: false, config: { maxLength: 20 } },
  {
    key: "internal_ref",
    label: "Internal ref",
    type: "text",
    required: false,
    config: { hidden: true },
  },
  { key: "divider", label: "Preferences", type: "section_header", required: false },
];

const VALID = {
  full_name: "Magnus Carlsen",
  email: "magnus@example.com",
  section: "open",
  terms: true,
};

describe("validation compiler", () => {
  const FIDE_ID: RegistrationFieldDescriptor = {
    key: "fide_id",
    label: "FIDE ID",
    type: "text",
    required: true,
    config: { defaultValue: "NA", pattern: "^(?:NA|[0-9]+)$" },
  };

  it("uses a configured default for omitted answers but preserves an explicit clear", () => {
    expect(validateRegistrationAnswers([FIDE_ID], {}).ok).toBe(true);
    expect(validateRegistrationAnswers([FIDE_ID], { fide_id: "NA" }).ok).toBe(true);
    expect(validateRegistrationAnswers([FIDE_ID], { fide_id: "12345678" }).ok).toBe(true);

    for (const fide_id of ["", "   "]) {
      const result = validateRegistrationAnswers([FIDE_ID], { fide_id });
      expect(result.ok).toBe(false);
      expect(result.issues[0]?.message).toMatch(/FIDE ID is required/i);
    }

    const invalid = validateRegistrationAnswers([FIDE_ID], { fide_id: "ABC123" });
    expect(invalid.ok).toBe(false);
    expect(invalid.issues[0]?.message).toBe("Invalid FIDE ID");
  });

  it("trims nonblank string answers before shared validation and output", () => {
    const result = validateRegistrationAnswers([FIDE_ID], { fide_id: " 12345678 " });
    expect(result.ok).toBe(true);
    expect(result.answers?.["fide_id"]).toBe("12345678");
  });

  it("accepts a minimal valid submission and strips absent optional fields", () => {
    const result = validateRegistrationAnswers(FORM, VALID);
    expect(result.ok).toBe(true);
    expect(result.answers).toEqual(VALID);
  });

  it("reports every required field that is missing, sorted deterministically", () => {
    const result = validateRegistrationAnswers(FORM, {});
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toEqual([
      "email",
      "full_name",
      "section",
      "terms",
    ]);
    expect(result.issues[0]!.message).toMatch(/required/);
  });

  it("treats blank strings and empty arrays as unanswered", () => {
    expect(isEmptyValue("   ")).toBe(true);
    expect(isEmptyValue([])).toBe(true);
    expect(isEmptyValue(false)).toBe(false);
    expect(isEmptyValue(0)).toBe(false);
    const result = validateRegistrationAnswers(FORM, { ...VALID, full_name: "  " });
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.path).toBe("full_name");
  });

  it("enforces length, regex, range, option and date rules", () => {
    const bad = validateRegistrationAnswers(FORM, {
      ...VALID,
      full_name: "M",
      email: "not-an-email",
      phone: "12",
      dob: "1899-01-01",
      rating: 9000,
      federation: "NORWAY",
      section: "u18",
      extras: ["lunch", "yacht"],
      notes: "x".repeat(21),
    });
    expect(bad.ok).toBe(false);
    const paths = bad.issues.map((issue) => issue.path);
    for (const path of [
      "full_name",
      "email",
      "phone",
      "dob",
      "rating",
      "federation",
      "section",
      "extras",
      "notes",
    ]) {
      expect(paths).toContain(path);
    }
  });

  it("enforces number ranges and integers", () => {
    const fields: RegistrationFieldDescriptor[] = [
      {
        key: "count",
        label: "Count",
        type: "number",
        required: true,
        config: { min: 1, max: 5, integer: true },
      },
    ];
    expect(validateRegistrationAnswers(fields, { count: 3 }).ok).toBe(true);
    expect(validateRegistrationAnswers(fields, { count: 0 }).ok).toBe(false);
    expect(validateRegistrationAnswers(fields, { count: 6 }).ok).toBe(false);
    expect(validateRegistrationAnswers(fields, { count: 2.5 }).ok).toBe(false);
    expect(validateRegistrationAnswers(fields, { count: "3" }).ok).toBe(false);
  });

  it("applies conditional requirement", () => {
    const missingGuardian = validateRegistrationAnswers(FORM, { ...VALID, section: "u12" });
    expect(missingGuardian.ok).toBe(false);
    expect(missingGuardian.issues.map((issue) => issue.path)).toEqual(["guardian_name"]);
    expect(
      validateRegistrationAnswers(FORM, { ...VALID, section: "u12", guardian_name: "Parent" }).ok,
    ).toBe(true);
  });

  it("strips answers for invisible and hidden fields by default", () => {
    const result = validateRegistrationAnswers(FORM, {
      ...VALID,
      tshirt_size: "m",
      internal_ref: "abc",
    });
    expect(result.ok).toBe(true);
    expect(result.answers).toEqual(VALID);
  });

  it("can reject inapplicable answers instead of stripping them", () => {
    const result = validateRegistrationAnswers(
      FORM,
      { ...VALID, tshirt_size: "m" },
      { stripInvisible: false },
    );
    expect(result.ok).toBe(false);
    expect(result.issues[0]).toEqual({
      path: "tshirt_size",
      message: "This field is not applicable",
    });
  });

  it("validates a conditionally visible field once it becomes visible", () => {
    const ok = validateRegistrationAnswers(FORM, {
      ...VALID,
      extras: ["tshirt"],
      tshirt_size: "s",
    });
    expect(ok.ok).toBe(true);
    const bad = validateRegistrationAnswers(FORM, {
      ...VALID,
      extras: ["tshirt"],
      tshirt_size: "xxl",
    });
    expect(bad.ok).toBe(false);
    expect(bad.issues[0]!.path).toBe("tshirt_size");
  });

  it("rejects unknown keys unless told otherwise", () => {
    const strict = validateRegistrationAnswers(FORM, { ...VALID, sneaky: 1 });
    expect(strict.ok).toBe(false);
    expect(strict.issues[0]!.message).toMatch(/Unknown field "sneaky"/);
    const lenient = validateRegistrationAnswers(
      FORM,
      { ...VALID, sneaky: 1 },
      { rejectUnknownKeys: false },
    );
    expect(lenient.ok).toBe(true);
    expect(lenient.answers).toEqual(VALID);
  });

  it("rejects non-object answer payloads", () => {
    for (const payload of [null, undefined, 42, "x", [1, 2]]) {
      const result = validateRegistrationAnswers(FORM, payload);
      expect(result.ok).toBe(false);
      expect(result.issues[0]!.message).toMatch(/must be an object/);
    }
  });

  it("requires acceptance for a must-accept checkbox", () => {
    const result = validateRegistrationAnswers(FORM, { ...VALID, terms: false });
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.path).toBe("terms");
  });

  it("normalizes federation codes to upper case", () => {
    const result = validateRegistrationAnswers(FORM, { ...VALID, federation: "nor" });
    expect(result.ok).toBe(true);
    expect(result.answers?.["federation"]).toBe("NOR");
  });

  it("validates file answers against extension and size limits", () => {
    const fields: RegistrationFieldDescriptor[] = [
      {
        key: "certificate",
        label: "Certificate",
        type: "file",
        required: true,
        config: { allowedExtensions: [".pdf", "PNG"], maxSizeBytes: 100 },
      },
    ];
    expect(
      validateRegistrationAnswers(fields, {
        certificate: { path: "a/b.pdf", name: "b.pdf", size: 50 },
      }).ok,
    ).toBe(true);
    expect(
      validateRegistrationAnswers(fields, {
        certificate: { path: "a/b.exe", name: "b.exe", size: 50 },
      }).ok,
    ).toBe(false);
    expect(
      validateRegistrationAnswers(fields, {
        certificate: { path: "a/b.pdf", name: "b.pdf", size: 500 },
      }).ok,
    ).toBe(false);
    expect(
      validateRegistrationAnswers(fields, { certificate: { name: "b.pdf", size: 5 } }).ok,
    ).toBe(false);
  });

  it("never collects a value for a section header", () => {
    const result = validateRegistrationAnswers(
      FORM,
      { ...VALID, divider: "anything" },
      { rejectUnknownKeys: false },
    );
    expect(result.ok).toBe(true);
    expect(result.answers?.["divider"]).toBeUndefined();
  });

  it("is a single reusable compiler: same schema instance validates repeatedly", () => {
    const schema = buildRegistrationSchema(FORM);
    expect(schema.safeParse(VALID).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse(VALID).success).toBe(true);
  });

  it("is deterministic across compilations", () => {
    const a = validateRegistrationAnswers(FORM, { ...VALID, email: "bad" });
    const b = validateRegistrationAnswers(FORM, { ...VALID, email: "bad" });
    expect(a).toEqual(b);
  });

  it("does not mutate the caller's answers", () => {
    const input = { ...VALID, extras: ["lunch"] };
    const snapshot = structuredClone(input);
    validateRegistrationAnswers(FORM, input);
    expect(input).toEqual(snapshot);
  });

  it("exposes visibility and requirement helpers for the renderer", () => {
    const fields = normalizeFields(FORM);
    const withTshirt = { ...VALID, extras: ["tshirt"] };
    const keys = visibleFields(fields, VALID).map((field) => field.key);
    expect(keys).not.toContain("tshirt_size");
    expect(keys).not.toContain("internal_ref");
    expect(visibleFields(fields, withTshirt).map((field) => field.key)).toContain("tshirt_size");

    const guardian = fields.find((field) => field.key === "guardian_name")!;
    expect(isFieldVisible(guardian, VALID)).toBe(true);
    expect(isFieldRequired(guardian, VALID)).toBe(false);
    expect(isFieldRequired(guardian, { ...VALID, section: "u12" })).toBe(true);

    const header = fields.find((field) => field.key === "divider")!;
    expect(isFieldRequired(header, VALID)).toBe(false);
  });
});

describe("condition evaluation", () => {
  const values = { a: "x", n: 5, list: ["p", "q"], blank: "" };

  it("supports every operator", () => {
    expect(evaluateCondition({ field: "a", operator: "equals", value: "x" }, values)).toBe(true);
    expect(evaluateCondition({ field: "a", operator: "not_equals", value: "x" }, values)).toBe(
      false,
    );
    expect(evaluateCondition({ field: "a", operator: "in", value: ["x", "y"] }, values)).toBe(true);
    expect(evaluateCondition({ field: "a", operator: "not_in", value: ["y"] }, values)).toBe(true);
    expect(evaluateCondition({ field: "list", operator: "contains", value: "q" }, values)).toBe(
      true,
    );
    expect(evaluateCondition({ field: "a", operator: "contains", value: "x" }, values)).toBe(true);
    expect(evaluateCondition({ field: "blank", operator: "is_empty" }, values)).toBe(true);
    expect(evaluateCondition({ field: "a", operator: "is_not_empty" }, values)).toBe(true);
    expect(evaluateCondition({ field: "n", operator: "gt", value: 4 }, values)).toBe(true);
    expect(evaluateCondition({ field: "n", operator: "gte", value: 5 }, values)).toBe(true);
    expect(evaluateCondition({ field: "n", operator: "lt", value: 5 }, values)).toBe(false);
    expect(evaluateCondition({ field: "n", operator: "lte", value: 5 }, values)).toBe(true);
  });

  it("returns false for incomparable operands rather than throwing", () => {
    expect(evaluateCondition({ field: "a", operator: "gt", value: 1 }, values)).toBe(false);
    expect(evaluateCondition({ field: "missing", operator: "equals", value: "x" }, values)).toBe(
      false,
    );
  });

  it("supports all/any groups and an absent condition", () => {
    expect(
      evaluateCondition(
        {
          all: [
            { field: "a", operator: "equals", value: "x" },
            { field: "n", operator: "gt", value: 1 },
          ],
        },
        values,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        {
          any: [
            { field: "a", operator: "equals", value: "zzz" },
            { field: "n", operator: "gt", value: 1 },
          ],
        },
        values,
      ),
    ).toBe(true);
    expect(
      evaluateCondition({ any: [{ field: "a", operator: "equals", value: "zzz" }] }, values),
    ).toBe(false);
    expect(evaluateCondition(undefined, values)).toBe(true);
  });

  it("compares arrays structurally", () => {
    expect(
      evaluateCondition({ field: "list", operator: "equals", value: ["p", "q"] }, values),
    ).toBe(true);
    expect(
      evaluateCondition({ field: "list", operator: "equals", value: ["q", "p"] }, values),
    ).toBe(false);
  });
});

describe("config parsing", () => {
  it("rejects malformed configuration", () => {
    expect(() => normalizeFieldConfig("nope", ["min"])).toThrow(RegistrationConfigError);
    expect(() => normalizeFieldConfig({ min: "1" }, ["min"])).toThrow(/finite number/);
    expect(() => normalizeFieldConfig({ minLength: -1 }, ["minLength"])).toThrow(
      /non-negative integer/,
    );
    expect(() => normalizeFieldConfig({ hidden: "yes" }, [])).toThrow(/must be a boolean/);
    expect(() => normalizeFieldConfig({ pattern: "([" }, ["pattern"])).toThrow(
      /valid regular expression/,
    );
    expect(() => normalizeFieldConfig({ minDate: "01-01-2020" }, ["minDate"])).toThrow(/ISO date/);
    expect(() =>
      normalizeFieldConfig({ minLength: 5, maxLength: 2 }, ["minLength", "maxLength"]),
    ).toThrow(/cannot exceed/);
    expect(() => normalizeFieldConfig({ min: 5, max: 2 }, ["min", "max"])).toThrow(/cannot exceed/);
    expect(() =>
      normalizeFieldConfig({ minDate: "2020-02-01", maxDate: "2020-01-01" }, [
        "minDate",
        "maxDate",
      ]),
    ).toThrow(/cannot exceed/);
    expect(() => normalizeFieldConfig({ options: [] }, ["options"])).toThrow(/non-empty array/);
    expect(() =>
      normalizeFieldConfig({ options: [{ value: "a" }, { value: "a" }] }, ["options"]),
    ).toThrow(/duplicate option value/);
    expect(() => normalizeFieldConfig({ options: [{ value: "" }] }, ["options"])).toThrow(
      /non-empty/,
    );
    expect(() =>
      normalizeFieldConfig({ options: [{ value: "a" }], maxSelections: 4 }, [
        "options",
        "maxSelections",
      ]),
    ).toThrow(/exceeds the number of options/);
    expect(() => normalizeFieldConfig({ allowedExtensions: [] }, ["allowedExtensions"])).toThrow(
      /non-empty array/,
    );
    expect(() =>
      normalizeFieldConfig({ visibleWhen: { field: "a", operator: "nope" } }, []),
    ).toThrow(/unknown condition operator/);
    expect(() =>
      normalizeFieldConfig({ visibleWhen: { field: "a", operator: "equals" } }, []),
    ).toThrow(/requires a value/);
    expect(() =>
      normalizeFieldConfig({ visibleWhen: { field: "a", operator: "in", value: "x" } }, []),
    ).toThrow(/array value/);
    expect(() => normalizeFieldConfig({ visibleWhen: { all: [] } }, [])).toThrow(/non-empty array/);
    expect(() => normalizeFieldConfig({ visibleWhen: { any: [] } }, [])).toThrow(/non-empty array/);
  });

  it("normalizes and freezes accepted configuration", () => {
    const config = normalizeFieldConfig(
      { options: [{ value: "a" }], allowedExtensions: [".PDF"], placeholder: "hi" },
      ["options", "allowedExtensions"],
    );
    expect(config.options).toEqual([{ value: "a", label: "a" }]);
    expect(config.allowedExtensions).toEqual(["pdf"]);
    expect(config.placeholder).toBe("hi");
    expect(Object.isFrozen(config)).toBe(true);
    expect(normalizeFieldConfig(null, [])).toEqual({});
    expect(normalizeFieldConfig({ min: undefined }, ["min"])).toEqual({});
  });
});
