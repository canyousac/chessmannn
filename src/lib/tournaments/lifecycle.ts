/**
 * Automatic tournament lifecycle (pure rules).
 *
 * There is exactly ONE tournament status system: the `tournaments.status`
 * column and its `tournament_status` enum. This module does not introduce a
 * second one — it only answers "given the facts already stored (rounds,
 * results, a published registration form), which status should this
 * tournament be in?".
 *
 * Safety rules, in order of importance:
 *
 *  1. Forward only. draft → registration → running → finished. A tournament is
 *     never walked backwards, and `archived` is terminal.
 *  2. A stored status ahead of what the facts prove is left alone. An existing
 *     `finished` tournament stays finished even if its round data is sparse.
 *  3. Registration availability is NOT the tournament lifecycle. A registration
 *     form can only nudge a genuinely pre-round `draft` tournament into
 *     `registration`; it can never move a running, finished or archived
 *     tournament, and closing a form never drops a tournament back to draft.
 *  4. Every step is checked against the existing transition validator
 *     (`isValidStatusTransition`). An illegal step is skipped, never forced.
 */

import { isValidStatusTransition } from "@/services/tournament/tournaments.schema";

export type TournamentLifecycleStatus =
  "draft" | "registration" | "running" | "finished" | "archived";

const RANK: Record<TournamentLifecycleStatus, number> = {
  draft: 0,
  registration: 1,
  running: 2,
  finished: 3,
  archived: 4,
};

const FORWARD_PATH: TournamentLifecycleStatus[] = ["draft", "registration", "running", "finished"];

export interface TournamentLifecycleFacts {
  /** The status currently stored on the row. */
  storedStatus: string | null | undefined;
  /** `tournaments.num_rounds` — the configured length of the event. */
  numRounds: number;
  /** Rounds that exist with pairings (status paired / in_progress / completed). */
  roundsStarted: number;
  /** Rounds whose results are locked in. */
  roundsCompleted: number;
  /** A registration form for this tournament is published. */
  hasPublishedRegistrationForm?: boolean;
  /** A required playoff exists and has not been decided yet. */
  playoffPending?: boolean;
}

function asLifecycleStatus(value: string | null | undefined): TournamentLifecycleStatus | null {
  if (!value) return null;
  return value in RANK ? (value as TournamentLifecycleStatus) : null;
}

/**
 * The status the stored facts justify, ignoring what is stored today.
 * Never returns `archived`: archiving stays an explicit organizer action.
 */
export function deriveTournamentLifecycleStatus(
  facts: TournamentLifecycleFacts,
): TournamentLifecycleStatus {
  const roundsPlanned = Math.max(0, facts.numRounds || 0);
  const completed = Math.max(0, facts.roundsCompleted || 0);
  const started = Math.max(0, facts.roundsStarted || 0);

  if (roundsPlanned > 0 && completed >= roundsPlanned && !facts.playoffPending) {
    return "finished";
  }
  if (started > 0 || completed > 0) return "running";
  if (facts.hasPublishedRegistrationForm) return "registration";
  return "draft";
}

/**
 * The status that should be written now, or `null` when nothing should change.
 *
 * Returns a value only when the derived status is strictly ahead of the stored
 * one AND every single step between them is accepted by the transition
 * validator.
 */
export function nextTournamentLifecycleStatus(
  facts: TournamentLifecycleFacts,
): TournamentLifecycleStatus | null {
  const stored = asLifecycleStatus(facts.storedStatus);
  // An unknown or missing stored status is left untouched: we never guess.
  if (!stored) return null;
  // Terminal. Archiving is deliberate and nothing automatic undoes it.
  if (stored === "archived") return null;

  const derived = deriveTournamentLifecycleStatus(facts);
  if (RANK[derived] <= RANK[stored]) return null;

  // Walk one legal step at a time so the existing validator (which only allows
  // adjacent forward moves) governs the whole path.
  let current: TournamentLifecycleStatus = stored;
  for (const step of FORWARD_PATH) {
    if (RANK[step] <= RANK[current]) continue;
    if (RANK[step] > RANK[derived]) break;
    if (!isValidStatusTransition(current, step)) return null;
    current = step;
  }

  return current === stored ? null : current;
}
