// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildPlayerDetailsSheet, playerDetailsFilename } from "@/lib/export/player-details";
import { preparePlayerDetailsDownload } from "@/lib/export/player-details-download";
import * as XLSX from "xlsx";

describe("collected player exports", () => {
  it("includes collected manual details but excludes empty and internal default columns", () => {
    const sheet = buildPlayerDetailsSheet(
      "Junior Open",
      [{ player: { name: "Aarav", rating: 0, phone: "9221234567", email: null, federation: "" } }],
      [],
    );
    expect(sheet.headers).toEqual(["Name", "Phone"]);
    expect(sheet.rows).toEqual([["Aarav", "9221234567"]]);
  });

  it("includes custom registration answers using their form labels and option labels", () => {
    const sheet = buildPlayerDetailsSheet(
      "School Event",
      [
        {
          player: { name: "Aarav" },
          registrations: [
            {
              form_id: "f1",
              answers: {
                full_name: "Aarav Reddy",
                school: "Oak School",
                grade: "g4",
                consent: false,
                unused: "",
                private_token: "secret",
              },
            },
          ],
        },
      ],
      [
        { form_id: "f1", field_key: "full_name", label: "Player name", field_type: "text" },
        { form_id: "f1", field_key: "school", label: "School", field_type: "text" },
        {
          form_id: "f1",
          field_key: "grade",
          label: "Grade",
          field_type: "select",
          config: { options: [{ value: "g4", label: "Grade 4" }] },
        },
        { form_id: "f1", field_key: "consent", label: "Consent", field_type: "boolean" },
        { form_id: "f1", field_key: "unused", label: "Empty", field_type: "text" },
        { form_id: "other", field_key: "private_token", label: "Wrong form", field_type: "text" },
      ],
    );
    expect(sheet.headers).toEqual(["Player name", "School", "Grade", "Consent"]);
    expect(sheet.rows).toEqual([["Aarav Reddy", "Oak School", "Grade 4", "No"]]);
  });

  it("preserves answered zero ratings, phone leading digits and multiselect values", () => {
    const sheet = buildPlayerDetailsSheet(
      "Open",
      [
        {
          player: { name: "A", rating: 0 },
          registrations: [
            { form_id: "f", answers: { rating: 0, phone: "9198765432", choices: ["one", "two"] } },
          ],
        },
      ],
      [
        { form_id: "f", field_key: "rating", label: "Rating", field_type: "rating" },
        { form_id: "f", field_key: "phone", label: "Phone", field_type: "phone" },
        { form_id: "f", field_key: "choices", label: "Choices", field_type: "multiselect" },
      ],
    );
    expect(sheet.rows).toEqual([["A", 0, "9198765432", "one, two"]]);
  });

  it("keeps missing values blank when only another selected player supplied the field", () => {
    const sheet = buildPlayerDetailsSheet(
      "Open",
      [{ player: { name: "A", email: "a@example.com" } }, { player: { name: "B" } }],
      [],
    );
    expect(sheet.headers).toEqual(["Name", "Email"]);
    expect(sheet.rows).toEqual([
      ["A", "a@example.com"],
      ["B", ""],
    ]);
  });

  it("uses the actual event or tournament name for Excel filenames", () => {
    expect(playerDetailsFilename("Junior Chess Festival")).toBe("Junior Chess Festival.xlsx");
    expect(playerDetailsFilename("Under 7")).toBe("Under 7.xlsx");
    expect(playerDetailsFilename("Open / Finals: 2026")).toBe("Open - Finals- 2026.xlsx");
  });

  it("prepares a genuine workbook with string cells, never spreadsheet formulas", async () => {
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    let blob: Blob | undefined;
    URL.createObjectURL = (value) => {
      if (value instanceof Blob) blob = value;
      return "blob:export";
    };
    URL.revokeObjectURL = () => undefined;
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = () => undefined;
    try {
      const download = await preparePlayerDetailsDownload({
        name: "Open",
        headers: ["Name", "Phone"],
        rows: [["=CMD()", "9221234567"]],
      });
      download();
      expect(blob?.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      if (!blob) throw new Error("No workbook downloaded");
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          reader.result instanceof ArrayBuffer
            ? resolve(reader.result)
            : reject(new Error("Invalid buffer"));
        reader.onerror = reject;
        reader.readAsArrayBuffer(blob);
      });
      const workbook = XLSX.read(buffer, { type: "array" });
      expect(workbook.Sheets.Players.A2.t).toBe("s");
      expect(workbook.Sheets.Players.A2.f).toBeUndefined();
      expect(XLSX.utils.sheet_to_json(workbook.Sheets.Players)).toEqual([
        { Name: "=CMD()", Phone: "9221234567" },
      ]);
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      HTMLAnchorElement.prototype.click = click;
    }
  });
});
