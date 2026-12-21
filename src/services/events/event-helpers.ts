/**
 * Pure business logic for the Event layer (ADR-0017). No I/O — deterministic
 * and unit tested. Server functions stay thin wrappers around these helpers.
 */
import type {
  EventRecord,
  EventSection,
  EventSectionStats,
  EventStats,
  ResolvedSectionInfo,
} from "./events.types";
import { isTournamentCompleted } from "@/services/tournament/status";
import { resolveTournamentLifecycleDisplay } from "@/lib/tournaments/display-status";

/** An event may only be deleted while it has no sections attached. */
export function canDeleteEvent(sectionCount: number): boolean {
  return sectionCount <= 0;
}

export function deleteBlockedMessage(name: string, sectionCount: number): string | null {
  if (canDeleteEvent(sectionCount)) return null;
  return `"${name}" still has ${sectionCount} section(s). Detach or delete the sections first, or Archive the event instead.`;
}

// Permanent (cascade) deletion of an event now lives in
// `@/lib/deletion/permanent-delete` + `@/services/deletion/*`: instead of
// refusing an event that collected sign-ups or payments, it requires the typed
// DELETE confirmation and then deletes the event with its tournaments and
// registration data. `canDeleteEvent` above still describes the *non*-cascading
// detach-first path used by the section guard.

/** `Name` → `Name (copy)` → `Name (copy 2)` … within the given name set. */
export function duplicateEventName(name: string, existing: readonly string[]): string {
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()));
  const first = `${name} (copy)`;
  if (!taken.has(first.toLowerCase())) return first;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${name} (copy ${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${name} (copy ${Date.now().toString(36)})`;
}

type EventInfo = Pick<EventRecord, "venue" | "start_date" | "end_date">;
type SectionInfo = Pick<EventSection, "venue" | "start_date" | "end_date">;

/**
 * Sections inherit venue/schedule from their event; a non-null value on the
 * section overrides the inherited one. Standalone tournaments (no event) simply
 * resolve to their own values.
 */
export function resolveSectionInfo(
  event: EventInfo | null | undefined,
  section: SectionInfo,
): ResolvedSectionInfo {
  const pick = <K extends keyof EventInfo>(key: K) => {
    const own = section[key];
    if (own !== null && own !== undefined && own !== "") {
      return { value: own as string, inherited: false };
    }
    return { value: (event?.[key] ?? null) as string | null, inherited: Boolean(event?.[key]) };
  };
  const venue = pick("venue");
  const start = pick("start_date");
  const end = pick("end_date");
  return {
    venue: venue.value,
    start_date: start.value,
    end_date: end.value,
    inherited: {
      venue: venue.inherited,
      start_date: start.inherited,
      end_date: end.inherited,
    },
  };
}

const ACTIVE_STATUSES = new Set(["running"]);

export type PublicEventDisplayStatus = "archived" | "closed" | "running" | "published";

/** Public event progress follows its sections instead of a stale stored draft value. */
export function resolvePublicEventDisplayStatus(
  eventStatus: string,
  sections: ReadonlyArray<{
    status: string;
    num_rounds: number;
    current_round: number;
  }>,
): PublicEventDisplayStatus {
  if (eventStatus === "archived") return "archived";
  if (isTournamentCompleted(eventStatus)) return "closed";

  const sectionStates = sections.map((section) =>
    resolveTournamentLifecycleDisplay({
      status: section.status,
      num_rounds: section.num_rounds,
      current_round: section.current_round,
    }),
  );
  if (sectionStates.length > 0 && sectionStates.every((status) => status === "closed")) {
    return "closed";
  }
  if (eventStatus === "running" || sectionStates.some((status) => status === "running")) {
    return "running";
  }
  return "published";
}

/** Event dashboard counters, aggregated from lazily loaded per-section stats. */
export function aggregateEventStats(sections: readonly EventSectionStats[]): EventStats {
  let players = 0;
  let games = 0;
  let completedSections = 0;
  let activeSections = 0;
  for (const s of sections) {
    players += s.players;
    games += s.games;
    if (isTournamentCompleted(s.status)) completedSections += 1;
    if (ACTIVE_STATUSES.has(s.status)) activeSections += 1;
  }
  return { sections: sections.length, players, games, completedSections, activeSections };
}

export interface SharedRegistrationPlan {
  /** `tournament_id -> player ids that still need inserting`. */
  perSection: { tournament_id: string; player_ids: string[] }[];
  /** Rows to upsert, flattened. */
  rows: { tournament_id: string; player_id: string }[];
  skipped: number;
}

/**
 * Shared registration reuses existing player records: a player selected for
 * several sections is enrolled once per section and never duplicated within a
 * section.
 */
export function planSharedRegistration(
  tournamentIds: readonly string[],
  playerIds: readonly string[],
  existing: readonly { tournament_id: string; player_id: string }[],
): SharedRegistrationPlan {
  const already = new Set(existing.map((e) => `${e.tournament_id}:${e.player_id}`));
  const uniquePlayers = [...new Set(playerIds.filter(Boolean))];
  const uniqueSections = [...new Set(tournamentIds.filter(Boolean))];
  const perSection: SharedRegistrationPlan["perSection"] = [];
  const rows: SharedRegistrationPlan["rows"] = [];
  let skipped = 0;
  for (const tournament_id of uniqueSections) {
    const ids: string[] = [];
    for (const player_id of uniquePlayers) {
      if (already.has(`${tournament_id}:${player_id}`)) {
        skipped += 1;
        continue;
      }
      ids.push(player_id);
      rows.push({ tournament_id, player_id });
    }
    perSection.push({ tournament_id, player_ids: ids });
  }
  return { perSection, rows, skipped };
}

/** Human-readable event date range. */
export function formatEventDates(
  start: string | null,
  end: string | null,
  locale?: string,
): string {
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  if (start && end) return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
  if (start) return `From ${fmt(start)}`;
  if (end) return `Until ${fmt(end)}`;
  return "Dates TBC";
}

/** Raw round shape used for cheap section statistics (no engine involvement). */
export interface ScoreboardRound {
  round_number: number;
  pairings:
    | {
        white_player_id: string | null;
        black_player_id: string | null;
        is_bye: boolean;
        results: { white_score: number }[] | { white_score: number } | null;
      }[]
    | null;
}

export interface Scoreboard {
  /** Number of played (scored, non-bye) games. */
  games: number;
  /** player_id -> total score. */
  scores: Map<string, number>;
}

/**
 * Counts games and sums raw scores straight from stored results. This is a
 * reporting aid only — ranking with tiebreaks remains the Standings Engine's
 * job (ADR-0003/0013), which this deliberately does not touch.
 */
export function scoreboardFromPairings(rounds: readonly ScoreboardRound[]): Scoreboard {
  const scores = new Map<string, number>();
  let games = 0;
  const add = (id: string | null, value: number) => {
    if (!id) return;
    scores.set(id, (scores.get(id) ?? 0) + value);
  };
  for (const round of rounds) {
    for (const pairing of round.pairings ?? []) {
      const result = Array.isArray(pairing.results) ? pairing.results[0] : pairing.results;
      if (!result) continue;
      const white = Number(result.white_score);
      if (!Number.isFinite(white)) continue;
      if (pairing.is_bye) {
        add(pairing.white_player_id, white);
        continue;
      }
      games += 1;
      add(pairing.white_player_id, white);
      add(pairing.black_player_id, 1 - white);
    }
  }
  return { games, scores };
}

/** Highest raw score; ties are listed together rather than broken arbitrarily. */
export function pickChampion(
  scores: ReadonlyMap<string, number>,
  names: ReadonlyMap<string, string>,
): string | null {
  let best = -Infinity;
  for (const value of scores.values()) if (value > best) best = value;
  if (best === -Infinity) return null;
  const leaders = [...scores.entries()]
    .filter(([, v]) => v === best)
    .map(([id]) => names.get(id) ?? "Unknown")
    .sort((a, b) => a.localeCompare(b));
  return leaders.length ? leaders.join(" / ") : null;
}

/**
 * UI-only consistency guidance between the organizer-controlled event status
 * and the statuses of its sections. Never mutates anything.
 */
export function eventStatusAdvisories(
  eventStatus: string,
  sections: ReadonlyArray<{ status: string }>,
): string[] {
  const notes: string[] = [];
  if (sections.length === 0) return notes;
  const finished = sections.filter((s) => isTournamentCompleted(s.status));
  const active = sections.filter((s) => s.status === "running" || s.status === "in_progress");

  if (finished.length === sections.length && !isTournamentCompleted(eventStatus)) {
    notes.push("All sections are finished. Consider updating the event status to Finished.");
  }
  if (eventStatus === "archived" && active.length > 0) {
    notes.push("Archived event contains active sections.");
  }
  if (eventStatus === "draft" && active.length > 0) {
    notes.push("Draft event contains active sections. Consider publishing the event.");
  }
  return notes;
}
