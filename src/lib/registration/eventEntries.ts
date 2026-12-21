// Phase 3 — event-level registration selection rules.
//
// Pure functions only: no Supabase, no React, no I/O. These are the single
// source of truth for "which tournaments of an event may this player select,
// and what does the selection cost". The SQL write path
// (public_submit_event_registration) mirrors the same rules, so a tampered
// client cannot claim a seat.

import { resolveCapacity } from "./capacity";
import { checkSelectionCount, type TournamentSelectionConfig } from "./tournamentSelection";

/** One tournament of an event a player may enter, as returned by SQL. */
export interface EventSelectableTournament {
  tournament_id: string;
  name: string;
  slug: string;
  /** public_token of that tournament's own published registration form. */
  token: string;
  capacity: number | null;
  waitlist_enabled: boolean;
  opens_at: string | null;
  closes_at: string | null;
  entry_fee: number;
  currency: string;
  consumed: number;
  waiting: number;
  full: boolean;
}

/**
 * Why a tournament can or cannot be selected.
 *   open         — a seat is available
 *   waitlist     — full, but the waiting list accepts entries
 *   not_open_yet — the tournament's own registration window has not started
 *   closed       — that window has elapsed
 *   full         — full with no waiting list
 */
export type EventTournamentSelectability = "open" | "waitlist" | "not_open_yet" | "closed" | "full";

export interface EventTournamentOption extends EventSelectableTournament {
  selectability: EventTournamentSelectability;
  selectable: boolean;
  /** Remaining seats, or null when the tournament has no capacity limit. */
  availableSeats: number | null;
  reason: string;
}

const REASONS: Readonly<Record<EventTournamentSelectability, string>> = {
  open: "Open for entries.",
  waitlist: "Full — you will be added to the waiting list.",
  not_open_yet: "Entries have not opened yet.",
  closed: "Entries are closed.",
  full: "Full — no waiting list.",
};

function toTime(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Resolves one tournament's selectability. Deterministic for a given `now`. */
export function resolveTournamentSelectability(
  row: EventSelectableTournament,
  now: Date = new Date(),
): EventTournamentSelectability {
  const at = now.getTime();
  const opens = toTime(row.opens_at);
  const closes = toTime(row.closes_at);
  if (opens !== null && at < opens) return "not_open_yet";
  if (closes !== null && at > closes) return "closed";

  const capacity = resolveCapacity({
    capacity: row.capacity,
    approved: row.consumed,
    pending: 0,
    waitlisted: row.waiting,
    waitlistEnabled: row.waitlist_enabled,
  });
  if (capacity.decision === "accept") return "open";
  if (capacity.decision === "waitlist") return "waitlist";
  return "full";
}

/** Decorates every tournament with its selectability. Order is preserved. */
export function buildTournamentOptions(
  rows: readonly EventSelectableTournament[],
  now: Date = new Date(),
): EventTournamentOption[] {
  return rows.map((row) => {
    const selectability = resolveTournamentSelectability(row, now);
    const availableSeats =
      row.capacity === null ? null : Math.max(0, row.capacity - Math.max(0, row.consumed));
    return {
      ...row,
      selectability,
      selectable: selectability === "open" || selectability === "waitlist",
      availableSeats,
      reason: REASONS[selectability],
    };
  });
}

export interface TournamentSelectionIssue {
  tournamentId: string;
  code: "UNKNOWN" | "NOT_SELECTABLE";
  message: string;
}

export interface TournamentSelectionResult {
  ok: boolean;
  /** De-duplicated ids, in the order the options are presented. */
  tournamentIds: string[];
  issues: TournamentSelectionIssue[];
}

/**
 * Validates a player's picks against the presented options. At least one
 * selection is required; unknown or non-selectable ids are rejected rather
 * than silently dropped, so the player is told what changed.
 */
export function validateTournamentSelection(
  options: readonly EventTournamentOption[],
  selectedIds: readonly string[],
): TournamentSelectionResult {
  const byId = new Map(options.map((option) => [option.tournament_id, option]));
  const seen = new Set<string>();
  const issues: TournamentSelectionIssue[] = [];

  for (const id of selectedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const option = byId.get(id);
    if (option === undefined) {
      issues.push({
        tournamentId: id,
        code: "UNKNOWN",
        message: "That tournament is not part of this event.",
      });
      continue;
    }
    if (!option.selectable) {
      issues.push({ tournamentId: id, code: "NOT_SELECTABLE", message: option.reason });
    }
  }

  const tournamentIds = options
    .filter((option) => seen.has(option.tournament_id))
    .map((option) => option.tournament_id);

  return { ok: issues.length === 0 && tournamentIds.length > 0, tournamentIds, issues };
}

export interface EventTournamentSubmissionValidation {
  ok: boolean;
  tournamentIds: string[];
  code:
    | "REGISTRATION_INVALID"
    | "REGISTRATION_NO_TOURNAMENT_SELECTED"
    | "REGISTRATION_TOURNAMENT_INELIGIBLE"
    | null;
  message: string | null;
}

/** Applies the organizer's selection mode to an untrusted server submission. */
export function validateEventTournamentSubmission(
  options: readonly EventTournamentOption[],
  selectedIds: readonly string[],
  config: TournamentSelectionConfig,
  allowDetailsOnly = false,
): EventTournamentSubmissionValidation {
  if (config.mode === "none") {
    return selectedIds.length === 0
      ? { ok: true, tournamentIds: [], code: null, message: null }
      : {
          ok: false,
          tournamentIds: [],
          code: "REGISTRATION_TOURNAMENT_INELIGIBLE",
          message: "Participants cannot choose tournaments for this event.",
        };
  }

  if (allowDetailsOnly && options.length === 0 && selectedIds.length === 0) {
    return { ok: true, tournamentIds: [], code: null, message: null };
  }

  const selection = validateTournamentSelection(options, selectedIds);
  const count = checkSelectionCount(config, selection.tournamentIds.length);

  if (selection.issues.length > 0) {
    return {
      ok: false,
      tournamentIds: selection.tournamentIds,
      code: "REGISTRATION_TOURNAMENT_INELIGIBLE",
      message: selection.issues.map((issue) => issue.message).join("\n"),
    };
  }
  if (selectedIds.length === 0 && !count.ok) {
    return {
      ok: false,
      tournamentIds: [],
      code: "REGISTRATION_NO_TOURNAMENT_SELECTED",
      message: count.message ?? "Select a tournament to continue.",
    };
  }
  if (!selection.ok) {
    return {
      ok: false,
      tournamentIds: selection.tournamentIds,
      code: "REGISTRATION_TOURNAMENT_INELIGIBLE",
      message: "One of the selected tournaments is not available for entry.",
    };
  }
  if (!count.ok) {
    return {
      ok: false,
      tournamentIds: selection.tournamentIds,
      code: "REGISTRATION_INVALID",
      message: count.message ?? "The tournament selection is invalid.",
    };
  }

  return { ok: true, tournamentIds: selection.tournamentIds, code: null, message: null };
}

export interface EventEntryFeeTotal {
  amount: number;
  currency: string;
  /** True when selected tournaments price in more than one currency. */
  mixedCurrency: boolean;
}

/**
 * Total entry fee for a selection. Currency is taken from the selected rows;
 * a mixed-currency selection is reported rather than silently summed.
 */
export function sumSelectedEntryFees(
  options: readonly EventTournamentOption[],
  selectedIds: readonly string[],
  fallbackCurrency = "INR",
): EventEntryFeeTotal {
  const selected = new Set(selectedIds);
  const rows = options.filter((option) => selected.has(option.tournament_id));
  const currencies = new Set(rows.map((row) => row.currency));
  const amount = rows.reduce((total, row) => total + (Number(row.entry_fee) || 0), 0);
  return {
    amount,
    currency: rows[0]?.currency ?? fallbackCurrency,
    mixedCurrency: currencies.size > 1,
  };
}

/** One created tournament entry, as returned by the submission. */
export interface EventRegistrationEntry {
  registration_id: string;
  tournament_id: string;
  name: string;
  slug: string;
  status: string;
  reference: string;
  public_token: string;
  registration_number?: string | null;
  waitlist_position?: number | null;
}

export interface EventEntriesSummary {
  total: number;
  confirmedSeats: number;
  waitlisted: number;
}

/** Aggregates created entries for the confirmation screen. */
export function summarizeEventEntries(
  entries: readonly EventRegistrationEntry[],
): EventEntriesSummary {
  let waitlisted = 0;
  for (const entry of entries) if (entry.status === "waitlisted") waitlisted += 1;
  return {
    total: entries.length,
    confirmedSeats: entries.length - waitlisted,
    waitlisted,
  };
}
