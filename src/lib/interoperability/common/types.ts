/**
 * Phase 16.3 — Tournament interoperability (ADR-0026).
 *
 * This module owns the *canonical* Gambit tournament document plus the
 * provider contract every federation format implements. Nothing here knows
 * about React, the DOM, Supabase or the pairing engine: formats are pure
 * text <-> canonical-document transforms so they can be unit tested and
 * reused by server functions, CLI scripts and future REST adapters alike.
 */

import type { ResultCode } from "@/services/round/rounds.schema";

export const CANONICAL_FORMAT_VERSION = "gambit-tournament-1.0";

/** Formats the registry can carry. `trfx`/`uscf`/`ecf` are reserved. */
export type InteropFormat = "trf" | "trfx" | "json" | "csv" | "uscf" | "ecf";

export type IssueSeverity = "error" | "warning" | "info";

/**
 * A single row-level finding. `line` is the 1-based line of the source
 * document when the finding came from parsing; `field` names the offending
 * canonical field when it came from semantic validation.
 */
export interface InteropIssue {
  code: string;
  severity: IssueSeverity;
  message: string;
  line?: number;
  field?: string;
  /** Start number / player id the issue refers to, when applicable. */
  subject?: string;
}

/* ------------------------------------------------------------------ */
/* Canonical document                                                   */
/* ------------------------------------------------------------------ */

export interface CanonicalPlayer {
  /** Stable identifier inside the document (a UUID when exported from Gambit). */
  id: string;
  /** FIDE "starting rank number": 1..N, unique, dense. */
  start_number: number;
  name: string;
  rating: number;
  federation: string | null;
  title: string | null;
  fide_id: string | null;
  birth_date: string | null;
  sex: "m" | "f" | null;
  is_active: boolean;
}

export interface CanonicalGame {
  round_number: number;
  board_number: number;
  white_id: string;
  black_id: string | null;
  is_bye: boolean;
  result_code: ResultCode | null;
  /** Score earned by the white seat; `null` while the board is unplayed. */
  white_score: number | null;
}

export interface CanonicalRound {
  round_number: number;
  status: "pending" | "paired" | "in_progress" | "completed";
  published_at: string | null;
  completed_at: string | null;
  /** True when the round contributes to standings. */
  is_scored: boolean;
  games: CanonicalGame[];
}

export interface CanonicalStandingRow {
  rank: number;
  player_id: string;
  score: number;
  tiebreaks: Record<string, number>;
}

export interface CanonicalTournamentMeta {
  name: string;
  slug: string;
  num_rounds: number;
  pairing_system: string;
  status: string;
  current_round: number;
  tiebreak_order: string[];
  city: string | null;
  federation: string | null;
  start_date: string | null;
  end_date: string | null;
  chief_arbiter: string | null;
  deputy_arbiter: string | null;
  time_control: string | null;
  tournament_type: string | null;
}

export interface CanonicalTournament {
  format_version: typeof CANONICAL_FORMAT_VERSION;
  tournament: CanonicalTournamentMeta;
  players: CanonicalPlayer[];
  rounds: CanonicalRound[];
  standings: CanonicalStandingRow[];
  /** ISO timestamp the document was produced at. Never used for identity. */
  exported_at: string;
}

/* ------------------------------------------------------------------ */
/* Reports                                                              */
/* ------------------------------------------------------------------ */

export interface InteropCounts {
  players: number;
  rounds: number;
  games: number;
  results: number;
  byes: number;
}

export interface ValidationReport {
  format: InteropFormat;
  ok: boolean;
  issues: InteropIssue[];
  errorCount: number;
  warningCount: number;
  /** Populated when the document parsed far enough to count entities. */
  counts: InteropCounts | null;
}

export interface ImportReport extends ValidationReport {
  sourceBytes: number;
  /** Non-null only when `ok` is true. */
  counts: InteropCounts | null;
}

export interface InteropFile {
  filename: string;
  mime: string;
  content: string;
}

export interface ExportReport {
  format: InteropFormat;
  ok: boolean;
  issues: InteropIssue[];
  errorCount: number;
  warningCount: number;
  counts: InteropCounts;
  files: Array<{ filename: string; bytes: number }>;
}

export interface ImportOutcome {
  document: CanonicalTournament | null;
  report: ImportReport;
}

export interface ExportOutcome {
  files: InteropFile[];
  report: ExportReport;
}

/** Datasets a tabular provider can emit. */
export const CSV_DATASETS = [
  "players",
  "standings",
  "cross-table",
  "results",
  "pairings",
  "event-summary",
] as const;
export type CsvDataset = (typeof CSV_DATASETS)[number];

export interface ExportOptions {
  /** Tabular providers only; ignored by single-file formats. */
  datasets?: readonly CsvDataset[];
  /** Overrides the filename stem (defaults to the tournament slug). */
  filenameStem?: string;
}

/* ------------------------------------------------------------------ */
/* Provider contract                                                    */
/* ------------------------------------------------------------------ */

/**
 * Every format — current or future — implements exactly this. Adding
 * TRFX/USCF/ECF later means adding a provider file and registering it; no
 * existing service changes (ADR-0026).
 */
export interface TournamentFormatProvider {
  readonly format: InteropFormat;
  readonly label: string;
  readonly extension: string;
  readonly mime: string;
  readonly capabilities: { readonly import: boolean; readonly export: boolean };
  export(document: CanonicalTournament, options?: ExportOptions): ExportOutcome;
  import(text: string): ImportOutcome;
  validate(text: string): ValidationReport;
}
