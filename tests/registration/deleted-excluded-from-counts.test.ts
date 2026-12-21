// Regression: a deleted submission ("magnus" on "more than 60 players
// registration") was still counted, showing 4 sign-ups for 3 real people.
// Every organizer count/list read must exclude deleted registrations.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const files = [
  "src/services/registration/registrationWorkspace.functions.ts",
  "src/services/registration/registrationForms.functions.ts",
  "src/services/registration/registrationDirectory.functions.ts",
  "src/services/registration/eventRegistrationCenter.functions.ts",
  "src/services/registration/registrationInbox.functions.ts",
];

describe("deleted registrations never count", () => {
  for (const file of files) {
    it(file, () => {
      const src = readFileSync(file, "utf8");
      const reads = src.split('.neq("source", "organizer")').length - 1;
      const filtered = src.match(/\.neq\("source", "organizer"\)\s*\.is\("deleted_at", null\)/g);
      expect(filtered?.length ?? 0).toBe(reads);
    });
  }
});
