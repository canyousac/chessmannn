import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("public tournament actions", () => {
  for (const path of [
    "src/routes/t.$slug.index.tsx",
    "src/components/public/mobile/PublicTournamentMobile.tsx",
  ]) {
    it(`keeps printing without export controls in ${path}`, () => {
      const source = readFileSync(path, "utf8");
      expect(source).not.toContain("ExportMenu");
      expect(source).not.toMatch(/>\s*Export\s*</);
      expect(source).toContain('to="/t/$slug/print"');
    });
  }
});
