// The registration form workspace saves with the shared FloatingSaveBar
// instead of a header save button. Source-shape assertions, in line with the
// existing UI suites.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const layout = readFileSync("src/routes/_authenticated/registrations.$formId.tsx", "utf8");
const editor = readFileSync(
  "src/components/registration/center/useRegistrationFormEditor.ts",
  "utf8",
);
const bar = readFileSync("src/components/ui/floating-save-bar.tsx", "utf8");

describe("registration workspace save bar", () => {
  it("removes the header save button in favour of the floating bar", () => {
    expect(layout).not.toContain("HeaderPublishActions");
    expect(layout).toContain("FloatingSaveBar");
    // The bar renders after the tab content in both layouts.
    expect(layout.match(/<WorkspaceSaveBar \/>/g)?.length).toBe(2);
  });

  it("keeps the save shortcut and validation gate on the bar", () => {
    expect(bar).toContain("data-save-shortcut");
    expect(layout).toContain("saveDisabled={saving || blocked}");
    expect(layout).toContain("Fix the listed problems before saving");
  });

  it("discard reverts the shared draft to the last saved form", () => {
    expect(editor).toContain("discard: () => {");
    expect(editor).toMatch(/savedRef\.current = \{\s*fields: savedFields/);
    expect(editor).toContain("forgetSelection();");
  });
});
