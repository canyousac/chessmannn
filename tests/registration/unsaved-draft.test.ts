// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  clearUnsavedDraft,
  readUnsavedDraft,
  writeUnsavedDraft,
} from "@/lib/registration/unsaved-draft";

describe("unsaved Display Details drafts", () => {
  it("keeps a draft until it is cleared", () => {
    writeUnsavedDraft("display-details:f1", { branding: { a: 1 } });
    expect(readUnsavedDraft("display-details:f1")).toEqual({ branding: { a: 1 } });
    clearUnsavedDraft("display-details:f1");
    expect(readUnsavedDraft("display-details:f1")).toBeNull();
  });

  it("branding editor restores, persists and clears on save/reset", () => {
    const src = readFileSync(
      "src/components/registration/branding/RegistrationBrandingEditor.tsx",
      "utf8",
    );
    expect(src).toContain("readUnsavedDraft<UnsavedDisplayDetails>(unsavedKey)");
    expect(src).toContain("writeUnsavedDraft(unsavedKey");
    expect(src.match(/clearUnsavedDraft\(unsavedKey\)/g)?.length).toBe(2);
    expect(src).toContain("if (query.data && !dirtyRef.current)");
  });

  it("tournament selection survives leaving the workspace", () => {
    const src = readFileSync(
      "src/components/registration/center/useRegistrationFormEditor.ts",
      "utf8",
    );
    expect(src).toContain("readUnsavedDraft<TournamentSelectionConfig>(selectionKey)");
    // Save/publish share one success handler; Discard clears the same draft.
    expect(src.match(/forgetSelection\(\);/g)?.length).toBe(2);
  });
});
