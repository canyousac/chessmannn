// Phase 2.6 — CSV import, duplicate resolution and reporting (ADR-0027 §9).
//
// Everything domain-shaped is delegated, exactly as Phase 2.5 does:
//   CSV parse / coerce / validate → parseRegistrationImport
//   duplicate scoring             → scoreDuplicates (Phase 2.2)
//   merge                         → planMergeAnswers
//   allowed resolutions           → planDuplicateResolution → status machine
//   reports / analytics           → buildRegistrationReport, buildRegistrationAnalytics
//
// The CSV is always re-parsed on the server before a write: the preview the
// organizer saw is advisory, never the source of the inserted rows. Reads are
// pre-aggregated in SQL, so no path here loads the registration table.

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  applyExistingMatches,
  buildRegistrationAnalytics,
  buildRegistrationReport,
  importRowSubject,
  normalizeFields,
  normalizeName,
  parseRegistrationImport,
  planDuplicateResolution,
  planMergeAnswers,
  projectRegistration,
  scoreDuplicates,
  selectImportRows,
  type DuplicateCandidate,
  type DuplicateMatch,
  type ImportPreview,
  type NormalizedField,
  type RegistrationAggregate,
  type RegistrationAnalytics,
  type RegistrationReport,
  type RegistrationStatus,
} from "@/lib/registration";

import {
  importCommitSchema,
  importPreviewSchema,
  registrationReportSchema,
  resolveDuplicateSchema,
} from "./registrationHardening.schema";
import type { RegistrationFormFieldRow, RegistrationJson } from "./registration.types";

const RPC_ERRORS: Readonly<Record<string, string>> = {
  REGISTRATION_NOT_FOUND: "This registration is no longer available.",
  REGISTRATION_FORM_NOT_FOUND: "This tournament has no registration form.",
  REGISTRATION_TRANSITION_INVALID: "That status change is not allowed for this registration.",
  REGISTRATION_REASON_REQUIRED: "A reason is required.",
  REGISTRATION_CAPACITY_FULL: "The tournament is full and its waiting list is disabled.",
  REGISTRATION_IMPORT_TOO_LARGE: "An import may contain at most 10,000 rows.",
  REGISTRATION_INVALID: "The registration could not be saved.",
};

function rpcError(message: string): Error {
  for (const code of Object.keys(RPC_ERRORS)) {
    if (message.includes(code)) return new Error(RPC_ERRORS[code]!);
  }
  return new Error(message);
}

const FIELD_COLUMNS =
  "field_key, label, field_type, is_required, is_system, help_text, position, config";

interface FormRow {
  id: string;
  version: number;
  capacity: number | null;
  waitlist_enabled: boolean;
}

/** The published form for a tournament, plus its normalized field list. */
async function loadForm(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<{ form: FormRow; fields: readonly NormalizedField[] }> {
  const { data, error } = await supabase
    .from("registration_forms")
    .select("id, version, capacity, waitlist_enabled")
    .eq("tournament_id", tournamentId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(RPC_ERRORS["REGISTRATION_FORM_NOT_FOUND"]!);
  const form = data as unknown as FormRow;

  const { data: fieldRows, error: fieldError } = await supabase
    .from("registration_form_fields")
    .select(FIELD_COLUMNS)
    .eq("form_id", form.id)
    .order("position", { ascending: true });
  if (fieldError) throw new Error(fieldError.message);

  const fields = normalizeFields(
    ((fieldRows ?? []) as RegistrationFormFieldRow[]).map((field) => ({
      key: field.field_key,
      label: field.label,
      type: field.field_type,
      required: field.is_required,
      system: field.is_system,
      helpText: field.help_text,
      position: field.position,
      config: field.config as never,
    })),
  );
  return { form, fields };
}

interface CandidateRow {
  id: string;
  full_name: string;
  normalized_name: string;
  email: string | null;
  phone: string | null;
  dob: string | null;
  rating: number | null;
  federation: string | null;
  external_id: string | null;
}

/**
 * Scores the preview against existing registrations. Only the names, emails and
 * phones the file actually contains are probed, so the query stays proportional
 * to the upload rather than to the tournament.
 */
async function matchExisting(
  supabase: SupabaseClient,
  tournamentId: string,
  preview: ImportPreview,
): Promise<ImportPreview> {
  const rows = preview.rows.filter((row) => row.status === "valid");
  if (rows.length === 0) return preview;

  const names = new Set<string>();
  const emails = new Set<string>();
  const phones = new Set<string>();
  for (const row of rows) {
    names.add(normalizeName(row.projection.fullName));
    if (row.projection.email !== null) emails.add(row.projection.email.toLowerCase());
    if (row.projection.phone !== null) phones.add(row.projection.phone);
  }

  const { data, error } = await supabase.rpc("organizer_duplicate_candidates", {
    _tournament_id: tournamentId,
    _names: [...names],
    _emails: [...emails],
    _phones: [...phones],
  });
  if (error) throw new Error(error.message);

  const candidates: DuplicateCandidate[] = ((data ?? []) as CandidateRow[]).map((row) => ({
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    dob: row.dob,
    rating: row.rating,
    federation: row.federation,
    club: null,
    externalId: row.external_id,
  }));
  if (candidates.length === 0) return preview;

  const matches = new Map<number, DuplicateMatch>();
  for (const row of rows) {
    const report = scoreDuplicates(importRowSubject(row), candidates, { limit: 1 });
    if (report.best !== null) matches.set(row.line, report.best);
  }
  return applyExistingMatches(preview, matches);
}

export interface ImportPreviewResult {
  preview: ImportPreview;
  formId: string;
  capacity: number | null;
  waitlistEnabled: boolean;
}

/** Parse + validate + de-duplicate an upload without writing anything. */
export const previewRegistrationImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => importPreviewSchema.parse(data))
  .handler(async ({ data, context }): Promise<ImportPreviewResult> => {
    const { form, fields } = await loadForm(context.supabase, data.tournament_id);
    const parsed = parseRegistrationImport(data.csv, fields);
    const preview =
      parsed.rows.length === 0
        ? parsed
        : await matchExisting(context.supabase, data.tournament_id, parsed);
    return {
      preview,
      formId: form.id,
      capacity: form.capacity,
      waitlistEnabled: form.waitlist_enabled,
    };
  });

export interface ImportCommitResult {
  imported: number;
  waitlisted: number;
  skipped: number;
  /** Per-line outcome for the downloadable import report. */
  rows: readonly { line: number; registrationId: string | null; status: string }[];
  preview: ImportPreview;
}

/**
 * Writes the accepted rows in one transaction. The CSV is re-parsed and
 * re-scored here, so the client cannot smuggle in a row the engine rejected.
 */
export const importRegistrations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => importCommitSchema.parse(data))
  .handler(async ({ data, context }): Promise<ImportCommitResult> => {
    const { form, fields } = await loadForm(context.supabase, data.tournament_id);
    const parsed = parseRegistrationImport(data.csv, fields);
    const preview =
      parsed.rows.length === 0
        ? parsed
        : await matchExisting(context.supabase, data.tournament_id, parsed);

    const selected = selectImportRows(preview, { includeDuplicates: data.include_duplicates });
    if (selected.length === 0) {
      return {
        imported: 0,
        waitlisted: 0,
        skipped: preview.rows.length,
        rows: [],
        preview,
      };
    }

    const payload = selected.map((row) => {
      const projection = projectRegistration(row.answers);
      const external =
        row.answers["fide_id"] ?? row.answers["aicf_id"] ?? row.answers["external_id"];
      return {
        line: row.line,
        full_name: projection.fullName,
        normalized_name: projection.normalizedName,
        email: projection.email,
        phone: projection.phone,
        dob: projection.dob,
        rating: projection.rating,
        federation: projection.federation,
        external_id:
          typeof external === "string" && external.trim() !== "" ? external.trim() : null,
        answers: row.answers,
        duplicate:
          row.duplicate === null
            ? null
            : {
                decision: "warn",
                highestConfidence: row.duplicate.confidence,
                matches: [
                  {
                    candidateId: row.duplicate.candidateId,
                    score: row.duplicate.score,
                    confidence: row.duplicate.confidence,
                    reason: row.duplicate.reason,
                  },
                ],
              },
      };
    });

    const { data: result, error } = await context.supabase.rpc("organizer_import_registrations", {
      _form_id: form.id,
      _rows: payload,
      _respect_capacity: true,
    });
    if (error) throw rpcError(error.message);

    const outcome = (result ?? {}) as {
      imported?: number;
      waitlisted?: number;
      rows?: { line?: number; registration_id?: string; status?: string }[];
    };
    return {
      imported: outcome.imported ?? 0,
      waitlisted: outcome.waitlisted ?? 0,
      skipped: preview.rows.length - selected.length,
      rows: (outcome.rows ?? []).map((row) => ({
        line: row.line ?? 0,
        registrationId: row.registration_id ?? null,
        status: row.status ?? "pending",
      })),
      preview,
    };
  });

interface ReportPayload {
  capacity: number | null;
  waitlist_enabled: boolean | null;
  status_counts: Record<string, number> | null;
  source_counts: Record<string, number> | null;
  duplicate_counts: Record<string, number> | null;
  trend: { date: string; submitted: number; approved: number }[] | null;
  total: number | null;
  reviewed: number | null;
  deleted: number | null;
}

export interface RegistrationReportResult {
  report: RegistrationReport;
  analytics: RegistrationAnalytics;
}

/** Reports and analytics from one pre-aggregated round trip. */
export const getRegistrationReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => registrationReportSchema.parse(data))
  .handler(async ({ data, context }): Promise<RegistrationReportResult> => {
    const { data: payload, error } = await context.supabase.rpc("organizer_registration_report", {
      _tournament_id: data.tournament_id,
      _days: data.days,
    });
    if (error) throw new Error(error.message);
    const raw = (payload ?? {}) as ReportPayload;

    const aggregate: RegistrationAggregate = {
      capacity: raw.capacity ?? null,
      waitlistEnabled: raw.waitlist_enabled ?? true,
      statusCounts: raw.status_counts ?? {},
      sourceCounts: raw.source_counts ?? {},
      duplicateCounts: raw.duplicate_counts ?? {},
      trend: raw.trend ?? [],
      total: raw.total ?? 0,
      reviewed: raw.reviewed ?? 0,
      deleted: raw.deleted ?? 0,
    };

    return {
      report: buildRegistrationReport(aggregate, { days: data.days }),
      analytics: buildRegistrationAnalytics(aggregate, { days: Math.min(data.days, 14) }),
    };
  });

export interface ResolveDuplicateResult {
  registrationId: string;
  action: string;
  mergedInto: string | null;
  /** Answer keys the merge copied over, for the confirmation message. */
  filled: readonly string[];
  conflicts: readonly string[];
}

/**
 * Approve anyway / reject / merge / keep both. The status machine decides what
 * is legal, `planMergeAnswers` computes the merge, and SQL performs the move
 * through the same review function every other decision uses.
 */
export const resolveDuplicate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => resolveDuplicateSchema.parse(data))
  .handler(async ({ data, context }): Promise<ResolveDuplicateResult> => {
    const { data: row, error } = await context.supabase
      .from("registrations")
      .select("id, status, answers, form_id")
      .eq("id", data.registration_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error(RPC_ERRORS["REGISTRATION_NOT_FOUND"]!);
    const source = row as unknown as {
      status: RegistrationStatus;
      answers: Record<string, RegistrationJson>;
    };

    const plan = planDuplicateResolution({
      action: data.action,
      status: source.status,
      note: data.note,
      mergeInto: data.merge_into,
    });
    if (!plan.ok) throw new Error(plan.error ?? "This action is not allowed.");

    let filled: readonly string[] = [];
    let conflicts: readonly string[] = [];
    const params: Record<string, unknown> = {
      _registration_id: data.registration_id,
      _action: data.action,
      _note: plan.note,
      _merge_into: plan.mergeInto,
    };

    if (data.action === "merge" && plan.mergeInto !== null) {
      const { data: targetRow, error: targetError } = await context.supabase
        .from("registrations")
        .select("id, answers")
        .eq("id", plan.mergeInto)
        .maybeSingle();
      if (targetError) throw new Error(targetError.message);
      if (!targetRow) throw new Error(RPC_ERRORS["REGISTRATION_NOT_FOUND"]!);
      const target = targetRow as unknown as { answers: Record<string, RegistrationJson> };

      const merge = planMergeAnswers(target.answers, source.answers);
      filled = merge.filled;
      conflicts = merge.conflicts;
      const projection = projectRegistration(merge.answers);

      params["_merged_answers"] = merge.answers;
      params["_merged_full_name"] = projection.fullName;
      params["_merged_normalized_name"] = projection.normalizedName;
      params["_merged_email"] = projection.email;
      params["_merged_phone"] = projection.phone;
      params["_merged_dob"] = projection.dob;
      params["_merged_rating"] = projection.rating;
      params["_merged_federation"] = projection.federation;
    }

    const { error: rpcFailure } = await context.supabase.rpc("organizer_resolve_duplicate", params);
    if (rpcFailure) throw rpcError(rpcFailure.message);

    return {
      registrationId: data.registration_id,
      action: data.action,
      mergedInto: plan.mergeInto,
      filled,
      conflicts,
    };
  });
