// Phase 2.6 — request schemas for import, duplicate resolution and reporting.
//
// Shape and hard bounds only; every domain rule stays in the engine
// (src/lib/registration/*). The CSV itself is bounded here so a hostile upload
// cannot exhaust the worker before the parser sees it.

import { z } from "zod";

/** ~2 MB of text, comfortably above 10,000 typical registration rows. */
export const MAX_CSV_BYTES = 2_000_000;

export const importPreviewSchema = z.object({
  tournament_id: z.string().uuid(),
  csv: z.string().min(1).max(MAX_CSV_BYTES),
});

export const importCommitSchema = z.object({
  tournament_id: z.string().uuid(),
  csv: z.string().min(1).max(MAX_CSV_BYTES),
  include_duplicates: z.boolean().default(false),
});

export const registrationReportSchema = z.object({
  tournament_id: z.string().uuid(),
  days: z.number().int().min(1).max(365).default(30),
});

export const resolveDuplicateSchema = z.object({
  registration_id: z.string().uuid(),
  action: z.enum(["approve_anyway", "reject_duplicate", "merge", "keep_both"]),
  note: z.string().trim().max(1000).nullable().default(null),
  merge_into: z.string().uuid().nullable().default(null),
});
