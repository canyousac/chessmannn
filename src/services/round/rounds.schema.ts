import { z } from "zod";

/**
 * Round lifecycle (Phase 7).
 *
 * The UI-facing lifecycle has six phases; the database stores four
 * (`round_status` enum) plus `published_at`. The extra phases are derived,
 * not stored — no schema change required (see ADR-0010).
 *
 *   pending      status = 'pending'                      (no pairings yet)
 *   generated    status = 'paired', unpublished, untouched
 *   editable     status = 'paired', unpublished, manually edited
 *   published    status = 'paired', published_at set     (locked)
 *   in_progress  status = 'in_progress'
 *   completed    status = 'completed'
 */
export const ROUND_PHASES = [
  "pending",
  "generated",
  "editable",
  "published",
  "in_progress",
  "completed",
] as const;
export type RoundPhase = (typeof ROUND_PHASES)[number];

export type RoundStatus = "pending" | "paired" | "in_progress" | "completed";

export const ROUND_PHASE_LABELS: Record<RoundPhase, string> = {
  pending: "Pending",
  generated: "Generated",
  editable: "Editable",
  published: "Published",
  in_progress: "In progress",
  completed: "Completed",
};

export function deriveRoundPhase(input: {
  status: RoundStatus;
  published_at: string | null;
  pairing_count: number;
  has_manual_edits: boolean;
}): RoundPhase {
  if (input.status === "completed") return "completed";
  if (input.status === "in_progress") return "in_progress";
  if (input.status === "pending" || input.pairing_count === 0) return "pending";
  if (input.published_at) return "published";
  return input.has_manual_edits ? "editable" : "generated";
}

/** A published round's pairings are frozen until it is explicitly unpublished. */
export function isRoundLocked(phase: RoundPhase): boolean {
  return phase === "published" || phase === "in_progress" || phase === "completed";
}

export function canPublish(phase: RoundPhase): boolean {
  return phase === "generated" || phase === "editable";
}

export function canUnpublish(phase: RoundPhase): boolean {
  return phase === "published";
}

export function canStart(phase: RoundPhase): boolean {
  return phase === "published";
}

export function canComplete(phase: RoundPhase): boolean {
  return phase === "in_progress";
}

export function canEnterResults(phase: RoundPhase): boolean {
  return phase === "in_progress" || phase === "completed";
}

/**
 * A completed round is locked. An arbiter may reopen it to correct a
 * mis-entered result; the action is audited in `history_log`.
 */
export function canUnlockResults(phase: RoundPhase): boolean {
  return phase === "completed";
}

export const RESULT_CODES = [
  "1-0",
  "0-1",
  "0.5-0.5",
  "bye",
  "forfeit_w",
  "forfeit_b",
  "unplayed",
] as const;
export type ResultCode = (typeof RESULT_CODES)[number];

export const RESULT_LABELS: Record<ResultCode, string> = {
  "1-0": "White wins",
  "0-1": "Black wins",
  "0.5-0.5": "Draw",
  bye: "Bye",
  forfeit_w: "White forfeits",
  forfeit_b: "Black forfeits",
  unplayed: "Unplayed",
};

/** Canonical white score for each result code. Kept in one place. */
export function whiteScoreFor(code: ResultCode): number {
  switch (code) {
    case "1-0":
    case "bye":
    case "forfeit_b":
      return 1;
    case "0.5-0.5":
      return 0.5;
    default:
      return 0;
  }
}

export const tournamentIdSchema = z.object({ tournament_id: z.guid() });
export const roundIdSchema = z.object({ round_id: z.guid() });

export const generateRoundSchema = z.object({
  tournament_id: z.guid(),
  round_number: z.number().int().min(1).max(50).optional(),
  regenerate: z.boolean().default(false),
});

export const manualPairingSchema = z.object({
  board_number: z.number().int().min(1).max(500),
  white_player_id: z.guid(),
  black_player_id: z.guid().nullable(),
  is_bye: z.boolean().default(false),
});

export const savePairingsSchema = z.object({
  round_id: z.guid(),
  pairings: z.array(manualPairingSchema).min(1).max(500),
  bye_player_id: z.guid().nullable().default(null),
});

export const recordResultSchema = z.object({
  pairing_id: z.guid(),
  result_code: z.enum(RESULT_CODES),
});

export type ManualPairingInput = z.infer<typeof manualPairingSchema>;

/**
 * Production validator options (Phase 16.1, ADR-0023).
 *
 * `requireFullCoverage` turns the shared invariants into the complete round
 * contract the engine must satisfy: every eligible active player is seated
 * exactly once, and the bye exists if and only if the field is odd.
 */
export interface PairingSetValidationOptions {
  requireFullCoverage?: boolean;
}

/**
 * Shared invariants for any pairing set, run on the client for fast feedback
 * and re-run on the server for authority (ADR-0002).
 */
export function validatePairingSet(
  pairings: ManualPairingInput[],
  eligiblePlayerIds: Set<string>,
  options: PairingSetValidationOptions = {},
): string[] {
  const errors: string[] = [];
  const boards = new Set<number>();
  const seen = new Set<string>();
  let byeCount = 0;

  for (const p of pairings) {
    if (boards.has(p.board_number)) errors.push(`Duplicate board number ${p.board_number}.`);
    boards.add(p.board_number);

    const ids = [p.white_player_id, p.black_player_id].filter(Boolean) as string[];
    for (const id of ids) {
      if (!eligiblePlayerIds.has(id)) errors.push("A paired player is not enrolled or not active.");
      if (seen.has(id)) errors.push("A player appears on more than one board.");
      seen.add(id);
    }

    if (p.is_bye) {
      byeCount += 1;
      if (p.black_player_id) errors.push("A bye board cannot have a black player.");
      if (!eligiblePlayerIds.has(p.white_player_id)) {
        errors.push("The bye is assigned to a player who is not enrolled or not active.");
      }
    } else if (!p.black_player_id) {
      errors.push(`Board ${p.board_number} is missing a black player.`);
    } else if (p.black_player_id === p.white_player_id) {
      errors.push(`Board ${p.board_number} pairs a player against themselves.`);
    }
  }

  if (byeCount > 1) errors.push("Only one bye is allowed per round.");

  if (options.requireFullCoverage) {
    const missing = [...eligiblePlayerIds].filter((id) => !seen.has(id));
    if (missing.length > 0) {
      errors.push(`${missing.length} active player(s) are missing from this round.`);
    }
    const isOddField = eligiblePlayerIds.size % 2 === 1;
    if (isOddField && byeCount === 0) {
      errors.push("An odd number of active players requires exactly one bye.");
    }
    if (!isOddField && byeCount > 0) {
      errors.push("An even number of active players cannot have a bye.");
    }
  }

  return [...new Set(errors)];
}

/**
 * Phase 14.2 — Bug 1. A BYE board is an automatically completed game: the
 * seated player scores 1-0 without a result row ever being entered
 * (`compute-stats` already awards the point). Round completion therefore
 * counts a bye as resulted.
 */
export function isPairingResulted(pairing: { is_bye?: boolean; result?: unknown }): boolean {
  return Boolean(pairing.is_bye) || Boolean(pairing.result);
}

/** Resulted / total board counts for a round, byes included. */
export function roundResultCounts(pairings: Array<{ is_bye?: boolean; result?: unknown }>): {
  total: number;
  resulted: number;
  missing: number;
} {
  const total = pairings.length;
  const resulted = pairings.filter(isPairingResulted).length;
  return { total, resulted, missing: total - resulted };
}

/** Every playable game and every automatic BYE has a result. */
export function isRoundFullyResulted(
  pairings: Array<{ is_bye?: boolean; result?: unknown }>,
): boolean {
  if (pairings.length === 0) return false;
  return pairings.every(isPairingResulted);
}
