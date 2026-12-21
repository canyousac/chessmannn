/**
 * The ONE resolver for the user-facing tournament status.
 *
 * The database keeps its existing `tournaments.status` enum
 * (draft/registration/running/finished/archived) — nothing here renames,
 * migrates or writes it. This module only answers the presentation question:
 * "given what is already stored (stored status, round progress, public
 * visibility), which of the five organizer-facing states do we show?".
 *
 * States, in resolution priority:
 *
 *   ARCHIVED  — the organizer deliberately hid the tournament. An explicit
 *               organizer action, never produced by the automatic lifecycle,
 *               and outranking visibility so the badge always says Archived.
 *   OFFLINE   — `is_public = false`. Visibility, not lifecycle: the underlying
 *               lifecycle is untouched and resolvable via `resolveLifecycle`.
 *   CLOSED    — the tournament completed (stored finished/archived, or every
 *               configured round is completed). A calendar date alone never
 *               closes a tournament; `end_date` only reinforces a tournament
 *               whose rounds are already done.
 *   RUNNING   — at least one round has actually started.
 *   PUBLISHED — everything else. "Draft" is never shown to organizers.
 *
 * Registration-form state is deliberately absent: a registration form has its
 * own Draft/Published/Closed lifecycle and never drives this one.
 */

import { isTournamentCompleted } from "@/services/tournament/status";

export type TournamentDisplayStatus = "archived" | "offline" | "closed" | "running" | "published";

/**
 * Lifecycle only — what the tournament is doing, ignoring visibility and the
 * organizer's archive action. "archived" is deliberately excluded: it is not
 * part of the automatic lifecycle.
 */
export type TournamentLifecycleDisplayStatus = Exclude<
  TournamentDisplayStatus,
  "offline" | "archived"
>;

export interface TournamentDisplayFacts {
  /** Stored `tournaments.status` value. Unknown/missing values are tolerated. */
  status?: string | null;
  /** Public visibility. `false` = taken offline. Undefined = treat as public. */
  is_public?: boolean | null;
  /** Configured length of the tournament (`num_rounds`). */
  num_rounds?: number | null;
  /** Pointer advanced when a round is published/started (`current_round`). */
  current_round?: number | null;
  /** Optional precise counts when the caller already has the rounds loaded. */
  roundsStarted?: number | null;
  roundsCompleted?: number | null;
  /** Optional scheduling boundary; never closes a tournament on its own. */
  end_date?: string | null;
}

export type StatusTone = "success" | "warning" | "neutral" | "muted";

const DESCRIPTORS: Record<
  TournamentDisplayStatus,
  { label: string; tone: StatusTone; live: boolean }
> = {
  archived: { label: "Archived", tone: "muted", live: false },
  offline: { label: "Offline", tone: "muted", live: false },
  closed: { label: "Closed", tone: "neutral", live: false },
  running: { label: "Running", tone: "success", live: true },
  published: { label: "Published", tone: "warning", live: false },
};

function num(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function endDatePassed(endDate: string | null | undefined, now: Date): boolean {
  if (!endDate) return false;
  const end = new Date(`${endDate}T23:59:59`);
  if (Number.isNaN(end.getTime())) return false;
  return now.getTime() > end.getTime();
}

/**
 * The lifecycle state alone (published/running/closed), ignoring visibility.
 * Offline tournaments keep this value intact underneath the Offline chip.
 */
export function resolveTournamentLifecycleDisplay(
  facts: TournamentDisplayFacts,
  now: Date = new Date(),
): TournamentLifecycleDisplayStatus {
  const planned = num(facts.num_rounds);
  const completed = num(facts.roundsCompleted);
  const started = num(facts.roundsStarted);
  const pointer = num(facts.current_round);

  // Completion stays authoritative: the stored terminal statuses win outright.
  if (isTournamentCompleted(facts.status)) return "closed";
  // Every configured round scored — with or without an end date having passed.
  if (planned > 0 && completed >= planned) return "closed";
  // Reaching the last round (even after the end date) never closes a
  // tournament: that round may still be in progress with results pending.
  void endDatePassed;
  void now;

  // A round genuinely started — this is what makes a tournament Running, never
  // the arrival of the start date.
  if (facts.status === "running" || started > 0 || completed > 0 || pointer > 0) return "running";

  return "published";
}

/**
 * The user-facing status shown to organizers. The organizer's explicit archive
 * action takes precedence, then visibility, then the lifecycle.
 */
export function getTournamentDisplayStatus(
  facts: TournamentDisplayFacts,
  now: Date = new Date(),
): TournamentDisplayStatus {
  if (facts.status === "archived") return "archived";
  if (facts.is_public === false) return "offline";
  return resolveTournamentLifecycleDisplay(facts, now);
}

/** Label + tone for a resolved status, so every surface reads identically. */
export function tournamentDisplayDescriptor(status: TournamentDisplayStatus) {
  return DESCRIPTORS[status];
}

/** Convenience: resolve and describe in one call. */
export function getTournamentDisplayBadge(facts: TournamentDisplayFacts, now: Date = new Date()) {
  const status = getTournamentDisplayStatus(facts, now);
  return { status, ...DESCRIPTORS[status] };
}
