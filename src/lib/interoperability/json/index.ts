/**
 * JSON interchange provider. The wire format *is* the canonical document, so
 * a JSON round trip is exact; the parser only guards structure and types.
 */

import { z } from "zod";
import { CANONICAL_FORMAT_VERSION } from "../common/types";
import type {
  CanonicalTournament,
  ExportOptions,
  ExportOutcome,
  ImportOutcome,
  TournamentFormatProvider,
  ValidationReport,
} from "../common/types";
import { validateCanonical } from "../common/canonical";
import {
  countEntities,
  error,
  exportReport,
  importReport,
  validationReport,
  warning,
} from "../common/reports";
import { RESULT_CODES } from "@/services/round/rounds.schema";

const playerSchema = z.object({
  id: z.string().min(1),
  start_number: z.number().int(),
  name: z.string(),
  rating: z.number(),
  federation: z.string().nullable().default(null),
  title: z.string().nullable().default(null),
  fide_id: z.string().nullable().default(null),
  birth_date: z.string().nullable().default(null),
  sex: z.enum(["m", "f"]).nullable().default(null),
  is_active: z.boolean().default(true),
});

const gameSchema = z.object({
  round_number: z.number().int(),
  board_number: z.number().int(),
  white_id: z.string().min(1),
  black_id: z.string().min(1).nullable(),
  is_bye: z.boolean(),
  result_code: z.enum(RESULT_CODES).nullable().default(null),
  white_score: z.number().nullable().default(null),
});

const roundSchema = z.object({
  round_number: z.number().int(),
  status: z.enum(["pending", "paired", "in_progress", "completed"]),
  published_at: z.string().nullable().default(null),
  completed_at: z.string().nullable().default(null),
  is_scored: z.boolean(),
  games: z.array(gameSchema),
});

const metaSchema = z.object({
  name: z.string(),
  slug: z.string().default(""),
  num_rounds: z.number().int(),
  pairing_system: z.string().default("manual"),
  status: z.string().default("running"),
  current_round: z.number().int().default(0),
  tiebreak_order: z.array(z.string()).default([]),
  city: z.string().nullable().default(null),
  federation: z.string().nullable().default(null),
  start_date: z.string().nullable().default(null),
  end_date: z.string().nullable().default(null),
  chief_arbiter: z.string().nullable().default(null),
  deputy_arbiter: z.string().nullable().default(null),
  time_control: z.string().nullable().default(null),
  tournament_type: z.string().nullable().default(null),
});

export const canonicalDocumentSchema = z.object({
  format_version: z.string(),
  tournament: metaSchema,
  players: z.array(playerSchema),
  rounds: z.array(roundSchema),
  standings: z
    .array(
      z.object({
        rank: z.number().int(),
        player_id: z.string(),
        score: z.number(),
        tiebreaks: z.record(z.string(), z.number()).default({}),
      }),
    )
    .default([]),
  exported_at: z.string().default(() => new Date(0).toISOString()),
});

function parseJsonDocument(text: string) {
  const issues: ReturnType<typeof error>[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    issues.push(error("invalid_json", `The file is not valid JSON: ${(e as Error).message}`));
    return { document: null as CanonicalTournament | null, issues };
  }
  const parsed = canonicalDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    for (const i of parsed.error.issues) {
      issues.push(error("schema_violation", i.message, { field: i.path.join(".") }));
    }
    return { document: null as CanonicalTournament | null, issues };
  }
  if (parsed.data.format_version !== CANONICAL_FORMAT_VERSION) {
    issues.push(
      warning(
        "format_version_mismatch",
        `Document version "${parsed.data.format_version}" differs from "${CANONICAL_FORMAT_VERSION}".`,
      ),
    );
  }
  return {
    document: { ...parsed.data, format_version: CANONICAL_FORMAT_VERSION } as CanonicalTournament,
    issues,
  };
}

export const jsonProvider: TournamentFormatProvider = {
  format: "json",
  label: "Gambit JSON interchange",
  extension: "json",
  mime: "application/json",
  capabilities: { import: true, export: true },

  export(document: CanonicalTournament, options: ExportOptions = {}): ExportOutcome {
    const stem = options.filenameStem ?? document.tournament.slug ?? "tournament";
    const files = [
      {
        filename: `${stem}.json`,
        mime: "application/json",
        content: `${JSON.stringify(document, null, 2)}\n`,
      },
    ];
    return {
      files,
      report: exportReport("json", validateCanonical(document), countEntities(document), files),
    };
  },

  import(text: string): ImportOutcome {
    const { document, issues } = parseJsonDocument(text);
    if (!document) return { document: null, report: importReport("json", issues, text.length) };
    const all = [...issues, ...validateCanonical(document)];
    return { document, report: importReport("json", all, text.length, countEntities(document)) };
  },

  validate(text: string): ValidationReport {
    const { document, issues } = parseJsonDocument(text);
    if (!document) return validationReport("json", issues);
    return validationReport(
      "json",
      [...issues, ...validateCanonical(document)],
      countEntities(document),
    );
  },
};
