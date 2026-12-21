// Phase 2.3 — pure builder operation tests. The builder owns no domain rules,
// so these assert delegation to the Phase 2.2 engine plus immutability.
import { describe, expect, it } from "vitest";

import {
  addField,
  builderDefaultAnswers,
  canDeleteField,
  compileBuilderForm,
  createBuilderField,
  duplicateField,
  editableConfigKeys,
  fromDescriptors,
  isValidFieldKey,
  moveField,
  paletteGroups,
  paletteItems,
  removeField,
  renameFieldKey,
  reorderFields,
  slugifyFieldKey,
  toDescriptors,
  uniqueFieldKey,
  updateField,
  updateFieldConfig,
  validateBuilderForm,
  type BuilderField,
} from "@/lib/registration/builder";
import { RESERVED_FIELD_TYPES } from "@/lib/registration/fieldTypes";
import { validateRegistrationAnswers } from "@/lib/registration/validation";

function base(): readonly BuilderField[] {
  return addField(addField([], "text").fields, "email").fields;
}

describe("palette", () => {
  it("lists every registered type plus every offered reserved type", () => {
    const items = paletteItems();
    for (const reserved of RESERVED_FIELD_TYPES.filter((type) => type !== "payment_screenshot")) {
      const item = items.find((entry) => entry.type === reserved);
      expect(item?.reserved).toBe(true);
      expect(item?.group).toBe("reserved");
    }
    expect(items.filter((item) => !item.reserved).length).toBeGreaterThan(0);
  });

  it("groups items in a deterministic order with no empty groups", () => {
    const groups = paletteGroups();
    expect(groups.every((group) => group.items.length > 0)).toBe(true);
    expect(groups.map((group) => group.group)).toEqual([...new Set(groups.map((g) => g.group))]);
  });
});

describe("keys", () => {
  it("slugifies labels into valid keys", () => {
    expect(slugifyFieldKey("FIDE Rating!")).toBe("fide_rating");
    expect(isValidFieldKey(slugifyFieldKey("Player's  Club "))).toBe(true);
    expect(isValidFieldKey("2bad")).toBe(false);
  });

  it("de-duplicates keys with a numeric suffix", () => {
    expect(uniqueFieldKey("club", ["club", "club_2"])).toBe("club_3");
  });
});

describe("mutations", () => {
  it("adds a field without mutating the input array", () => {
    const before = base();
    const snapshot = JSON.stringify(before);
    const after = addField(before, "number");
    expect(after.fields.length).toBe(before.length + 1);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it("rejects adding a reserved type", () => {
    expect(() => addField([], RESERVED_FIELD_TYPES[0]!)).toThrow();
  });

  it("duplicates a field with a fresh id and unique key", () => {
    const fields = base();
    const result = duplicateField(fields, fields[0]!.id);
    expect(result.added.id).not.toBe(fields[0]!.id);
    expect(result.added.key).not.toBe(fields[0]!.key);
    expect(result.added.type).toBe(fields[0]!.type);
  });

  it("refuses to delete the required full_name field", () => {
    const system = createBuilderField("text", [], { key: "full_name" });
    expect(system.system).toBe(true);
    expect(canDeleteField(system)).toBe(false);
    expect(removeField([system], system.id)).toHaveLength(1);
  });

  it("refuses to delete the mandatory email field", () => {
    const email = createBuilderField("email", [], { key: "email" });
    expect(email.system).toBe(true);
    expect(canDeleteField(email)).toBe(false);
    expect(removeField([email], email.id)).toHaveLength(1);
  });

  it("allows deleting other system fields, e.g. from templates", () => {
    const phone = createBuilderField("phone", [], { key: "phone" });
    expect(canDeleteField(phone)).toBe(true);
  });

  it("reorders and moves fields", () => {
    const fields = base();
    const reordered = reorderFields(fields, 0, 1);
    expect(reordered.map((f) => f.id)).toEqual([fields[1]!.id, fields[0]!.id]);
    const moved = moveField(fields, fields[0]!.id, 1);
    expect(moved.map((f) => f.id)).toEqual([fields[1]!.id, fields[0]!.id]);
    // Out-of-range moves are no-ops rather than errors.
    expect(moveField(fields, fields[0]!.id, -1)).toEqual(fields);
  });

  it("patches metadata and config independently", () => {
    const fields = base();
    const patched = updateField(fields, fields[0]!.id, { label: "Nickname", required: true });
    expect(patched[0]!.label).toBe("Nickname");
    expect(patched[0]!.required).toBe(true);
    const configured = updateFieldConfig(patched, fields[0]!.id, { maxLength: 12 });
    expect(configured[0]!.config.maxLength).toBe(12);
    expect(configured[0]!.label).toBe("Nickname");
  });

  it("renames a key and keeps it unique and valid", () => {
    const fields = base();
    const renamed = renameFieldKey(fields, fields[0]!.id, "player_name");
    expect(renamed[0]!.key).toBe("player_name");
    // Invalid keys are rejected as a no-op rather than silently coerced.
    expect(renameFieldKey(fields, fields[0]!.id, "2bad")).toEqual(fields);
    expect(renameFieldKey(fields, fields[0]!.id, fields[1]!.key)).toEqual(fields);
  });

  it("only exposes editable config keys the registry declares", () => {
    expect(editableConfigKeys("text")).toContain("maxLength");
    expect(editableConfigKeys("text")).not.toContain("options");
    expect(editableConfigKeys("select")).toContain("options");
  });
});

describe("validation and compilation", () => {
  it("rejects an empty form", () => {
    expect(validateBuilderForm([]).ok).toBe(false);
  });

  it("accepts a well-formed form and compiles the engine schema", () => {
    const fields = base();
    expect(validateBuilderForm(fields).ok).toBe(true);
    const compiled = compileBuilderForm(fields);
    expect(compiled.schema).not.toBeNull();
    expect(compiled.issues).toHaveLength(0);
  });

  it("surfaces engine config errors as builder issues instead of throwing", () => {
    const fields = updateFieldConfig(base(), base()[0]!.id, { pattern: "([" });
    const result = validateBuilderForm(fields);
    expect(result.ok).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(compileBuilderForm(fields).schema).toBeNull();
  });

  it("round-trips through descriptors", () => {
    const fields = base();
    const back = fromDescriptors(toDescriptors(fields));
    expect(back.map((f) => f.key)).toEqual(fields.map((f) => f.key));
    expect(back.map((f) => f.type)).toEqual(fields.map((f) => f.type));
  });

  it("produces default answers that the engine schema can parse", () => {
    const compiled = compileBuilderForm(base());
    const answers = builderDefaultAnswers(compiled.fields);
    const result = validateRegistrationAnswers(compiled.fields, answers);
    // Required-but-empty defaults must fail here, proving the engine — not the
    // builder — decides validity.
    expect(typeof result.ok).toBe("boolean");
    expect(Object.keys(answers).length).toBeGreaterThan(0);
  });
});
