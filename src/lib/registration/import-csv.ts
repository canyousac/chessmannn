// Phase 2.6 — CSV registration import (pure engine).
//
// Nothing here re-implements a registration rule. Column values are coerced to
// the shapes the Phase 2.2 field registry already describes, then handed to
// `validateRegistrationAnswers` (the single validation source of truth) and to
// `scoreDuplicates` (the single duplicate scorer). The projection into system
// columns is `projectRegistration`, exactly as the public write path uses it.
//
// The output is an import report: every input line ends up in exactly one
// bucket with a reason. There is no silent failure and no partial row.

import { parseCsv } from "@/lib/csv/players-csv";
import { toCsv } from "@/lib/export/csv";

import { scoreDuplicates, type DuplicateCandidate, type DuplicateMatch } from "./duplicate-scoring";
import type { NormalizedField } from "./fieldRegistry";
import { getFieldEntry } from "./fieldRegistry";
import type { FieldValue } from "./fieldTypes";
import { projectRegistration, type RegistrationProjection } from "./submission";
import { validateRegistrationAnswers, type RegistrationAnswers } from "./validation";

// ---------------------------------------------------------------------------
// Header mapping
// ---------------------------------------------------------------------------

/**
 * Header alias → ordered candidate field keys. The first candidate the form
 * actually declares wins, so a form that stores a FIDE number as `external_id`
 * and a form that declares a dedicated `fide_id` field both import cleanly.
 */
export const HEADER_ALIASES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  name: ["full_name", "name"],
  full_name: ["full_name", "name"],
  player: ["full_name", "name"],
  player_name: ["full_name", "name"],
  dob: ["dob", "date_of_birth"],
  date_of_birth: ["dob", "date_of_birth"],
  birth_date: ["dob", "date_of_birth"],
  birthdate: ["dob", "date_of_birth"],
  gender: ["gender", "sex"],
  sex: ["gender", "sex"],
  phone: ["phone", "mobile", "contact"],
  mobile: ["phone", "mobile"],
  contact: ["phone", "contact"],
  email: ["email", "email_address"],
  email_address: ["email"],
  e_mail: ["email"],
  mail: ["email"],
  rating: ["rating", "elo"],
  elo: ["rating"],
  fide_rating: ["rating"],
  fide_id: ["fide_id", "fide", "external_id"],
  fide: ["fide_id", "fide", "external_id"],
  fide_no: ["fide_id", "external_id"],
  aicf_id: ["aicf_id", "aicf", "external_id"],
  aicf: ["aicf_id", "aicf", "external_id"],
  club: ["club", "club_name", "academy"],
  club_name: ["club"],
  academy: ["club"],
  federation: ["federation", "country"],
  country: ["federation", "country"],
  fed: ["federation"],
  category: ["category", "section", "age_group"],
  section: ["category", "section"],
  age_group: ["category", "age_group"],
});

/** Lower-cased, underscore-separated form of a CSV header or field label. */
export function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export type MappingSource = "key" | "label" | "alias" | "unmapped";

export interface ImportColumnMapping {
  header: string;
  index: number;
  /** `null` when the column is ignored. */
  fieldKey: string | null;
  source: MappingSource;
}

/**
 * Resolves CSV headers onto form field keys. Exact keys win, then labels, then
 * the alias table — so organizer-defined custom fields import automatically as
 * soon as their key or label appears as a column.
 */
export function mapHeaders(
  headers: readonly string[],
  fields: readonly NormalizedField[],
): readonly ImportColumnMapping[] {
  const byKey = new Map<string, string>();
  const byLabel = new Map<string, string>();
  for (const field of fields) {
    if (!getFieldEntry(field.type, field.key).renderer.collectsValue) continue;
    byKey.set(normalizeHeader(field.key), field.key);
    byLabel.set(normalizeHeader(field.label), field.key);
  }

  const used = new Set<string>();
  return Object.freeze(
    headers.map((header, index) => {
      const normalized = normalizeHeader(header);
      const candidates: { key: string; source: MappingSource }[] = [];
      const direct = byKey.get(normalized);
      if (direct !== undefined) candidates.push({ key: direct, source: "key" });
      const labelled = byLabel.get(normalized);
      if (labelled !== undefined) candidates.push({ key: labelled, source: "label" });
      for (const alias of HEADER_ALIASES[normalized] ?? []) {
        const aliasKey = byKey.get(normalizeHeader(alias));
        if (aliasKey !== undefined) candidates.push({ key: aliasKey, source: "alias" });
      }

      const picked = candidates.find((candidate) => !used.has(candidate.key));
      if (picked === undefined) {
        return { header, index, fieldKey: null, source: "unmapped" as MappingSource };
      }
      used.add(picked.key);
      return { header, index, fieldKey: picked.key, source: picked.source };
    }),
  );
}

// ---------------------------------------------------------------------------
// Cell coercion
// ---------------------------------------------------------------------------

const TRUE_VALUES = new Set(["yes", "y", "true", "1", "on"]);
const FALSE_VALUES = new Set(["no", "n", "false", "0", "off"]);

function optionValue(field: NormalizedField, raw: string): string | null {
  const options = field.config.options ?? [];
  if (options.length === 0) return raw;
  const needle = raw.trim().toLowerCase();
  const match = options.find(
    (option) =>
      option.value.toLowerCase() === needle || (option.label ?? "").toLowerCase() === needle,
  );
  return match ? match.value : null;
}

export interface CoercedCell {
  value: FieldValue | undefined;
  /** Present when the raw text cannot be represented in this field's type. */
  issue: string | null;
}

/** Text → the value shape the field's validator expects. Never throws. */
export function coerceCell(field: NormalizedField, raw: string): CoercedCell {
  const text = raw.trim();
  if (text === "") return { value: undefined, issue: null };

  switch (field.type) {
    case "number":
    case "rating": {
      const numeric = Number(text.replace(/[, ]/g, ""));
      if (!Number.isFinite(numeric)) {
        return { value: undefined, issue: `${field.label} must be a number` };
      }
      return { value: numeric, issue: null };
    }
    case "boolean":
    case "checkbox": {
      const lowered = text.toLowerCase();
      if (TRUE_VALUES.has(lowered)) return { value: true, issue: null };
      if (FALSE_VALUES.has(lowered)) return { value: false, issue: null };
      return { value: undefined, issue: `${field.label} must be yes or no` };
    }
    case "date": {
      const iso = toIsoDate(text);
      if (iso === null) {
        return { value: undefined, issue: `${field.label} must be a date (YYYY-MM-DD)` };
      }
      return { value: iso, issue: null };
    }
    case "multiselect": {
      const parts = text
        .split(/[;|]/)
        .map((part) => part.trim())
        .filter((part) => part !== "");
      const values: string[] = [];
      for (const part of parts) {
        const value = optionValue(field, part);
        if (value === null) {
          return { value: undefined, issue: `"${part}" is not an option of ${field.label}` };
        }
        values.push(value);
      }
      return { value: values, issue: null };
    }
    case "select":
    case "radio": {
      const value = optionValue(field, text);
      if (value === null) {
        return { value: undefined, issue: `"${text}" is not an option of ${field.label}` };
      }
      return { value, issue: null };
    }
    default:
      return { value: text, issue: null };
  }
}

/** Accepts `YYYY-MM-DD`, `DD/MM/YYYY` and `DD-MM-YYYY`; rejects anything else. */
export function toIsoDate(text: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return validDate(iso[1]!, iso[2]!, iso[3]!);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (dmy) return validDate(dmy[3]!, dmy[2]!.padStart(2, "0"), dmy[1]!.padStart(2, "0"));
  return null;
}

function validDate(year: string, month: string, day: string): string | null {
  const value = `${year}-${month}-${day}`;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10) === value ? value : null;
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export type ImportRowStatus = "valid" | "invalid" | "duplicate_file" | "duplicate_existing";

export const IMPORT_ROW_STATUS_LABELS: Readonly<Record<ImportRowStatus, string>> = Object.freeze({
  valid: "Ready to import",
  invalid: "Cannot be imported",
  duplicate_file: "Duplicate row in this file",
  duplicate_existing: "Matches an existing registration",
});

export interface ImportRowIssue {
  column: string | null;
  message: string;
}

export interface ImportRow {
  /** 1-based line number in the uploaded file, header included. */
  line: number;
  status: ImportRowStatus;
  answers: RegistrationAnswers;
  projection: RegistrationProjection;
  issues: readonly ImportRowIssue[];
  /** Set for both duplicate buckets; `candidateId` is a line number for in-file matches. */
  duplicate: DuplicateMatch | null;
  /** Columns present in the file but not part of the form. */
  ignored: readonly string[];
}

export interface ImportSummary {
  total: number;
  valid: number;
  invalid: number;
  duplicateInFile: number;
  duplicateExisting: number;
}

export interface ImportPreview {
  mappings: readonly ImportColumnMapping[];
  unmappedHeaders: readonly string[];
  /** Form fields that are required but have no column at all. */
  missingRequired: readonly string[];
  rows: readonly ImportRow[];
  summary: ImportSummary;
  /** File-level failure (empty file, no usable columns). Rows is empty then. */
  fatal: string | null;
}

export interface ImportOptions {
  /** Duplicate score at or above which a row is flagged. Default 0.6. */
  duplicateThreshold?: number;
  /** Hard cap on parsed rows. Default 10000 — the hardening target. */
  maxRows?: number;
}

export const MAX_IMPORT_ROWS = 10_000;

function emptySummary(): ImportSummary {
  return { total: 0, valid: 0, invalid: 0, duplicateInFile: 0, duplicateExisting: 0 };
}

function subjectOf(row: Pick<ImportRow, "projection" | "answers">): DuplicateCandidate {
  const club = row.answers["club"];
  const external = row.answers["fide_id"] ?? row.answers["aicf_id"] ?? row.answers["external_id"];
  return {
    id: "",
    fullName: row.projection.fullName,
    email: row.projection.email,
    phone: row.projection.phone,
    dob: row.projection.dob,
    rating: row.projection.rating,
    federation: row.projection.federation,
    club: typeof club === "string" ? club : null,
    externalId: typeof external === "string" ? external : null,
  };
}

/** The duplicate subject a row contributes, for scoring against the database. */
export function importRowSubject(row: ImportRow): DuplicateCandidate {
  return subjectOf(row);
}

/**
 * Parses, coerces, validates and de-duplicates an uploaded CSV against the
 * published form definition. Existing-registration matching is applied
 * afterwards by `applyExistingMatches`, because that needs a database read.
 */
export function parseRegistrationImport(
  text: string,
  fields: readonly NormalizedField[],
  options: ImportOptions = {},
): ImportPreview {
  const threshold = options.duplicateThreshold ?? 0.6;
  const maxRows = options.maxRows ?? MAX_IMPORT_ROWS;
  const grid = parseCsv(text);

  if (grid.length === 0) {
    return {
      mappings: [],
      unmappedHeaders: [],
      missingRequired: [],
      rows: [],
      summary: emptySummary(),
      fatal: "The file is empty.",
    };
  }

  const headers = grid[0]!;
  const mappings = mapHeaders(headers, fields);
  const mapped = mappings.filter((mapping) => mapping.fieldKey !== null);
  const unmappedHeaders = mappings
    .filter((mapping) => mapping.fieldKey === null)
    .map((mapping) => mapping.header.trim())
    .filter((header) => header !== "");

  const collecting = fields.filter(
    (field) => getFieldEntry(field.type, field.key).renderer.collectsValue,
  );
  const byKey = new Map(collecting.map((field) => [field.key, field]));
  const mappedKeys = new Set(mapped.map((mapping) => mapping.fieldKey!));
  const missingRequired = collecting
    .filter((field) => field.required && !mappedKeys.has(field.key))
    .map((field) => field.label);

  if (!mappedKeys.has("full_name")) {
    return {
      mappings,
      unmappedHeaders,
      missingRequired,
      rows: [],
      summary: emptySummary(),
      fatal: "The file needs a name column that matches the registration form.",
    };
  }

  const body = grid.slice(1, maxRows + 1);
  const rows: ImportRow[] = [];
  const seen: DuplicateCandidate[] = [];
  const summary = emptySummary();

  body.forEach((cells, offset) => {
    const line = offset + 2;
    const issues: ImportRowIssue[] = [];
    const raw: Record<string, FieldValue> = {};

    for (const mapping of mapped) {
      const field = byKey.get(mapping.fieldKey!);
      if (field === undefined) continue;
      const cell = coerceCell(field, cells[mapping.index] ?? "");
      if (cell.issue !== null) issues.push({ column: mapping.header, message: cell.issue });
      else if (cell.value !== undefined) raw[field.key] = cell.value;
    }

    const validation = validateRegistrationAnswers(collecting, raw);
    if (!validation.ok) {
      for (const issue of validation.issues) {
        issues.push({ column: issue.path === "" ? null : issue.path, message: issue.message });
      }
    }

    const answers = validation.ok ? validation.answers : (raw as RegistrationAnswers);
    const projection = projectRegistration(answers);
    if (projection.fullName === "") {
      issues.push({ column: null, message: "A name is required" });
    }

    let status: ImportRowStatus = issues.length > 0 ? "invalid" : "valid";
    let duplicate: DuplicateMatch | null = null;

    if (status === "valid") {
      const subject = subjectOf({ answers, projection });
      const report = scoreDuplicates(subject, seen, { threshold, limit: 1 });
      if (report.best !== null) {
        status = "duplicate_file";
        duplicate = report.best;
      }
      seen.push({ ...subject, id: String(line) });
    }

    summary.total += 1;
    if (status === "valid") summary.valid += 1;
    else if (status === "invalid") summary.invalid += 1;
    else summary.duplicateInFile += 1;

    rows.push({
      line,
      status,
      answers,
      projection,
      issues: Object.freeze(issues),
      duplicate,
      ignored: unmappedHeaders,
    });
  });

  const truncated =
    grid.length - 1 > maxRows
      ? `Only the first ${maxRows} rows were read; the file has ${grid.length - 1}.`
      : null;

  return {
    mappings,
    unmappedHeaders: Object.freeze(unmappedHeaders),
    missingRequired: Object.freeze(missingRequired),
    rows: Object.freeze(rows),
    summary,
    fatal: truncated,
  };
}

/**
 * Folds database matches into a preview. Scoring is the shared engine; this only
 * re-buckets rows and recounts the summary.
 */
export function applyExistingMatches(
  preview: ImportPreview,
  matches: ReadonlyMap<number, DuplicateMatch>,
): ImportPreview {
  const summary = emptySummary();
  const rows = preview.rows.map((row) => {
    const match = matches.get(row.line);
    const next: ImportRow =
      match !== undefined && row.status === "valid"
        ? { ...row, status: "duplicate_existing", duplicate: match }
        : row;
    summary.total += 1;
    if (next.status === "valid") summary.valid += 1;
    else if (next.status === "invalid") summary.invalid += 1;
    else if (next.status === "duplicate_file") summary.duplicateInFile += 1;
    else summary.duplicateExisting += 1;
    return next;
  });
  return { ...preview, rows: Object.freeze(rows), summary };
}

/**
 * Rows an import may write. Duplicates are opt-in: they are imported flagged so
 * the organizer resolves them in the inbox rather than losing them silently.
 */
export function selectImportRows(
  preview: ImportPreview,
  options: { includeDuplicates?: boolean } = {},
): readonly ImportRow[] {
  const includeDuplicates = options.includeDuplicates ?? false;
  return preview.rows.filter(
    (row) =>
      row.status === "valid" ||
      (includeDuplicates &&
        (row.status === "duplicate_existing" || row.status === "duplicate_file")),
  );
}

/** Deterministic per-line report, downloadable next to the import itself. */
export function importReportCsv(preview: ImportPreview): string {
  return toCsv(
    ["line", "name", "email", "phone", "rating", "status", "detail"],
    preview.rows.map((row) => [
      row.line,
      row.projection.fullName,
      row.projection.email ?? "",
      row.projection.phone ?? "",
      row.projection.rating ?? "",
      row.status,
      row.issues.length > 0
        ? row.issues.map((issue) => issue.message).join("; ")
        : (row.duplicate?.reason ?? ""),
    ]),
  );
}
