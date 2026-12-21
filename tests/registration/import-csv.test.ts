// Phase 2.6 — CSV import engine. Asserts mapping, coercion, delegation to the
// Phase 2.2 validator/scorer, and that no row is ever silently dropped.
import { describe, expect, it } from "vitest";

import {
  applyExistingMatches,
  coerceCell,
  importReportCsv,
  mapHeaders,
  normalizeFields,
  normalizeHeader,
  parseRegistrationImport,
  selectImportRows,
  toIsoDate,
  type RegistrationFieldDescriptor,
} from "@/lib/registration";

const FORM: RegistrationFieldDescriptor[] = [
  { key: "full_name", label: "Full name", type: "text", required: true },
  { key: "email", label: "Email", type: "email", required: false },
  { key: "phone", label: "Phone", type: "phone", required: false },
  { key: "dob", label: "Date of birth", type: "date", required: false },
  { key: "rating", label: "Rating", type: "rating", required: false },
  { key: "federation", label: "Federation", type: "federation", required: false },
  {
    key: "category",
    label: "Category",
    type: "select",
    required: true,
    config: {
      options: [
        { value: "open", label: "Open" },
        { value: "u12", label: "Under 12" },
      ],
    },
  },
  { key: "club", label: "Club", type: "text", required: false },
  { key: "consent", label: "Consent", type: "boolean", required: false },
];

const FIELDS = normalizeFields(FORM);

function field(key: string) {
  return FIELDS.find((candidate) => candidate.key === key)!;
}

describe("normalizeHeader", () => {
  it("collapses punctuation and case", () => {
    expect(normalizeHeader("  FIDE ID ")).toBe("fide_id");
    expect(normalizeHeader("Date-of-Birth")).toBe("date_of_birth");
  });
});

describe("mapHeaders", () => {
  it("maps by key, label and alias", () => {
    const mappings = mapHeaders(["Player Name", "E-mail", "Elo", "Nickname"], FIELDS);
    expect(mappings.map((mapping) => mapping.fieldKey)).toEqual([
      "full_name",
      "email",
      "rating",
      null,
    ]);
    expect(mappings[3]!.source).toBe("unmapped");
  });

  it("maps a custom field by its own label", () => {
    const custom = normalizeFields([
      ...FORM,
      { key: "tshirt_size", label: "T-Shirt Size", type: "text", required: false },
    ]);
    const mappings = mapHeaders(["Full name", "T-Shirt Size"], custom);
    expect(mappings[1]!.fieldKey).toBe("tshirt_size");
  });

  it("never binds two columns to the same field", () => {
    const mappings = mapHeaders(["Name", "Full name"], FIELDS);
    expect(mappings.filter((mapping) => mapping.fieldKey === "full_name")).toHaveLength(1);
  });
});

describe("coerceCell", () => {
  it("treats blank as absent", () => {
    expect(coerceCell(field("rating"), "   ")).toEqual({ value: undefined, issue: null });
  });

  it("parses numbers, booleans and dates", () => {
    expect(coerceCell(field("rating"), "1,850").value).toBe(1850);
    expect(coerceCell(field("consent"), "Yes").value).toBe(true);
    expect(coerceCell(field("consent"), "0").value).toBe(false);
    expect(coerceCell(field("dob"), "05/03/2011").value).toBe("2011-03-05");
  });

  it("reports unusable values instead of throwing", () => {
    expect(coerceCell(field("rating"), "abc").issue).toContain("must be a number");
    expect(coerceCell(field("consent"), "maybe").issue).toContain("yes or no");
    expect(coerceCell(field("dob"), "31/02/2011").issue).toContain("must be a date");
  });

  it("resolves select options by value or label", () => {
    expect(coerceCell(field("category"), "Under 12").value).toBe("u12");
    expect(coerceCell(field("category"), "open").value).toBe("open");
    expect(coerceCell(field("category"), "U9").issue).toContain("not an option");
  });
});

describe("toIsoDate", () => {
  it("accepts ISO and day-first formats only", () => {
    expect(toIsoDate("2011-03-05")).toBe("2011-03-05");
    expect(toIsoDate("5-3-2011")).toBe("2011-03-05");
    expect(toIsoDate("March 5 2011")).toBeNull();
    expect(toIsoDate("2011-02-30")).toBeNull();
  });
});

describe("parseRegistrationImport", () => {
  it("reports an empty file", () => {
    const preview = parseRegistrationImport("", FIELDS);
    expect(preview.fatal).toBe("The file is empty.");
    expect(preview.rows).toEqual([]);
  });

  it("refuses a file with no name column", () => {
    const preview = parseRegistrationImport("Email\na@b.com\n", FIELDS);
    expect(preview.fatal).toContain("name column");
  });

  it("buckets valid, invalid and duplicate rows", () => {
    const csv = [
      "Name,Email,Rating,Category,DOB",
      "Anita Rao,anita@example.com,1850,Open,2011-03-05",
      "Bala K,bala@example.com,abc,Open,",
      "Anita Rao,anita@example.com,1850,Open,2011-03-05",
      "Chandra M,chandra@example.com,1500,,",
    ].join("\n");
    const preview = parseRegistrationImport(csv, FIELDS);

    expect(preview.summary.total).toBe(4);
    expect(preview.rows.map((row) => row.status)).toEqual([
      "valid",
      "invalid",
      "duplicate_file",
      "invalid",
    ]);
    expect(preview.rows.map((row) => row.line)).toEqual([2, 3, 4, 5]);
    expect(preview.summary.valid).toBe(1);
    expect(preview.summary.invalid).toBe(2);
    expect(preview.summary.duplicateInFile).toBe(1);
    for (const row of preview.rows) {
      if (row.status === "invalid") expect(row.issues.length).toBeGreaterThan(0);
      if (row.status === "duplicate_file") expect(row.duplicate).not.toBeNull();
    }
  });

  it("lists ignored columns and uncovered required fields", () => {
    const preview = parseRegistrationImport("Name,Nickname\nAnita Rao,Ani\n", FIELDS);
    expect(preview.unmappedHeaders).toEqual(["Nickname"]);
    expect(preview.missingRequired).toEqual(["Category"]);
  });

  it("caps the row count and says so", () => {
    const csv = ["Name,Category", ...Array.from({ length: 5 }, (_, i) => `P${i},Open`)].join("\n");
    const preview = parseRegistrationImport(csv, FIELDS, { maxRows: 3 });
    expect(preview.rows).toHaveLength(3);
    expect(preview.fatal).toContain("first 3 rows");
  });
});

describe("applyExistingMatches / selectImportRows", () => {
  const preview = parseRegistrationImport("Name,Category\nAnita Rao,Open\nBala K,Open\n", FIELDS);
  const matches = new Map([
    [
      3,
      {
        candidateId: "reg-1",
        score: 0.9,
        confidence: "high" as const,
        reason: "Matches on name, email",
        matched: [],
      },
    ],
  ]);

  it("re-buckets and recounts", () => {
    const merged = applyExistingMatches(preview, matches);
    expect(merged.rows[1]!.status).toBe("duplicate_existing");
    expect(merged.summary).toMatchObject({ total: 2, valid: 1, duplicateExisting: 1 });
  });

  it("excludes duplicates unless asked", () => {
    expect(selectImportRows(preview)).toHaveLength(2);
    const merged = applyExistingMatches(preview, matches);
    expect(selectImportRows(merged)).toHaveLength(1);
    expect(selectImportRows(merged, { includeDuplicates: true })).toHaveLength(2);
  });
});

describe("importReportCsv", () => {
  it("emits one line per input row with a status", () => {
    const preview = parseRegistrationImport(
      "Name,Category,Rating\nAnita Rao,Open,1850\nBala K,Open,abc\n",
      FIELDS,
    );
    const lines = importReportCsv(preview).trim().split(/\r?\n/);
    expect(lines[0]).toBe("line,name,email,phone,rating,status,detail");
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain("invalid");
  });
});
