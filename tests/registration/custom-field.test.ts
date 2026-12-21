import { describe, expect, it } from "vitest";

import {
  CUSTOM_FIELD_TYPES,
  addCustomField,
  addField,
  paletteItems,
} from "@/lib/registration/builder";

describe("custom field", () => {
  it("is offered first in the palette", () => {
    expect(paletteItems()[0]).toMatchObject({
      type: "custom",
      label: "Custom field",
      group: "custom",
      reserved: false,
    });
  });

  it("adds an organizer-named field with a readable key", () => {
    const { fields: base } = addField([], "email");
    const { fields, added } = addCustomField(base, {
      label: "School name",
      type: "text",
      required: true,
    });
    expect(fields).toHaveLength(2);
    expect(added).toMatchObject({
      label: "School name",
      key: "school_name",
      type: "text",
      required: true,
    });
  });

  it("offers every addable answer type, including Photo", () => {
    for (const option of CUSTOM_FIELD_TYPES) {
      expect(() =>
        addCustomField([], { label: `My ${option.label}`, type: option.type, required: false }),
      ).not.toThrow();
    }
    expect(CUSTOM_FIELD_TYPES.map((option) => option.type)).toEqual(
      expect.arrayContaining([
        "email",
        "phone",
        "radio",
        "multiselect",
        "checkbox",
        "file",
        "photo",
      ]),
    );
  });

  it("rejects an empty name", () => {
    expect(() => addCustomField([], { label: "  ", type: "text", required: false })).toThrow();
  });
});
