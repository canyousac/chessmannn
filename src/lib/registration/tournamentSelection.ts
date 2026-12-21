// Event registration forms — tournament selection rules.
//
// Pure functions only: no React, no Supabase, no I/O. This is the single source
// of truth for "which tournaments of an event may a participant pick, and how
// many". The organizer builder, the public selector and the anonymous write
// path all read the same helpers, so a tampered client cannot bypass a rule.

/**
 * `single` = exactly one tournament, `multiple` = one or more, `none` = the
 * participant registers for the event only; the organizer assigns tournaments
 * later. `none` is only ever an explicit organizer choice — never a fallback.
 */
export type TournamentSelectionMode = "single" | "multiple" | "none";

export interface TournamentSelectionConfig {
  mode: TournamentSelectionMode;
  /** Allowed tournaments. Empty = every tournament of the event. */
  tournamentIds: string[];
  /** Minimum picks required. Always at least 1. */
  minSelections: number;
  /** Maximum picks allowed, or null for no limit. */
  maxSelections: number | null;
}

export const DEFAULT_TOURNAMENT_SELECTION: TournamentSelectionConfig = {
  mode: "multiple",
  tournamentIds: [],
  minSelections: 1,
  maxSelections: null,
};

function toPositiveInt(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return null;
  const rounded = Math.floor(parsed);
  return rounded >= 1 ? rounded : null;
}

/**
 * Reads a stored/unknown configuration into a valid one. Anything missing or
 * malformed falls back to the defaults rather than throwing, so an older form
 * row (or `{}`) keeps working.
 */
export function normalizeTournamentSelection(raw: unknown): TournamentSelectionConfig {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_TOURNAMENT_SELECTION, tournamentIds: [] };
  }
  const source = raw as Record<string, unknown>;
  const mode: TournamentSelectionMode =
    source["mode"] === "single" ? "single" : source["mode"] === "none" ? "none" : "multiple";

  const ids = Array.isArray(source["tournamentIds"])
    ? Array.from(
        new Set(
          (source["tournamentIds"] as unknown[]).filter(
            (id): id is string => typeof id === "string" && id.trim() !== "",
          ),
        ),
      )
    : [];

  if (mode === "none") {
    return { mode, tournamentIds: ids, minSelections: 1, maxSelections: null };
  }
  if (mode === "single") {
    return { mode, tournamentIds: ids, minSelections: 1, maxSelections: 1 };
  }

  const min = toPositiveInt(source["minSelections"]) ?? 1;
  const max = toPositiveInt(source["maxSelections"]);
  return {
    mode,
    tournamentIds: ids,
    minSelections: max !== null ? Math.min(min, max) : min,
    maxSelections: max,
  };
}

/**
 * Restricts a list of the event's tournaments to those the organizer made
 * available. An empty allow-list means "all of them"; unknown configured ids
 * are ignored, so removing a tournament from the event can never blank the
 * public selector.
 */
export function filterAvailableTournaments<T extends { tournament_id: string }>(
  rows: readonly T[],
  config: TournamentSelectionConfig,
): T[] {
  if (config.mode === "none") return [];
  if (config.tournamentIds.length === 0) return [...rows];
  const allowed = new Set(config.tournamentIds);
  return rows.filter((row) => allowed.has(row.tournament_id));
}

/**
 * Returns the authoritative tournament ids used by the checkout and submit
 * paths. Most modes implicitly select a sole eligible tournament; callers can
 * disable that behavior when the participant must explicitly choose one.
 */
export function resolveSubmissionTournamentIds<T extends { tournament_id: string }>(
  tournaments: readonly T[],
  selectedIds: readonly string[],
  allowImplicitSingleSelection = true,
): string[] {
  const eligibleIds = new Set(tournaments.map((row) => row.tournament_id));
  const validSelectedIds = Array.from(new Set(selectedIds)).filter((id) => eligibleIds.has(id));

  if (validSelectedIds.length > 0) return validSelectedIds;
  if (allowImplicitSingleSelection && tournaments.length === 1 && tournaments[0]) {
    return [tournaments[0].tournament_id];
  }
  return [];
}

export interface SelectionCountCheck {
  ok: boolean;
  message: string | null;
}

/** Enforces the minimum / maximum number of picks. */
export function checkSelectionCount(
  config: TournamentSelectionConfig,
  count: number,
): SelectionCountCheck {
  if (config.mode === "none") return { ok: true, message: null };
  if (config.mode === "single" && count > 1) {
    return { ok: false, message: "Choose one tournament only." };
  }
  if (count < config.minSelections) {
    return {
      ok: false,
      message:
        config.minSelections === 1
          ? config.mode === "single"
            ? "Select one tournament to continue."
            : "Select at least one tournament to enter."
          : `Select at least ${config.minSelections} tournaments to enter.`,
    };
  }
  if (config.maxSelections !== null && count > config.maxSelections) {
    return {
      ok: false,
      message:
        config.maxSelections === 1
          ? "Choose one tournament only."
          : `You can choose up to ${config.maxSelections} tournaments.`,
    };
  }
  return { ok: true, message: null };
}

/**
 * Applies a participant tap to the current selection, respecting the mode and
 * the maximum. In `single` mode a new pick replaces the previous one; in
 * `multiple` mode a pick beyond the maximum is refused (selection unchanged).
 */
export function toggleSelection(
  config: TournamentSelectionConfig,
  selectedIds: readonly string[],
  tournamentId: string,
): string[] {
  if (selectedIds.includes(tournamentId)) {
    return selectedIds.filter((id) => id !== tournamentId);
  }
  if (config.mode === "single") return [tournamentId];
  if (config.maxSelections !== null && selectedIds.length >= config.maxSelections) {
    return [...selectedIds];
  }
  return [...selectedIds, tournamentId];
}

/** Short participant-facing rule summary shown above the selector. */
export function describeSelectionRule(config: TournamentSelectionConfig): string {
  if (config.mode === "none") return "The organizer will assign tournaments after registration.";
  if (config.mode === "single") return "Choose one tournament.";
  if (config.maxSelections !== null) {
    const upTo =
      config.maxSelections === 1
        ? "Choose one tournament."
        : `Choose up to ${config.maxSelections} tournaments.`;
    return config.minSelections > 1
      ? `Choose between ${config.minSelections} and ${config.maxSelections} tournaments.`
      : upTo;
  }
  return config.minSelections > 1
    ? `Choose at least ${config.minSelections} tournaments.`
    : "Choose one or more tournaments.";
}

/** True when participants register for the event without picking a tournament. */
export function isEventOnlySelection(config: TournamentSelectionConfig): boolean {
  return config.mode === "none";
}
