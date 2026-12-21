import { z } from "zod";
import { RESULT_CODES, type ResultCode } from "@/services/round/rounds.schema";

export { RESULT_CODES, type ResultCode };

/**
 * Result codes that may be assigned to a normal (non-bye) pairing. `bye`
 * is reserved for pairings that are structurally byes and is written
 * implicitly at round-generation time.
 */
export const PLAYABLE_RESULT_CODES = [
  "1-0",
  "0-1",
  "0.5-0.5",
  "forfeit_w",
  "forfeit_b",
  "unplayed",
] as const;
export type PlayableResultCode = (typeof PLAYABLE_RESULT_CODES)[number];

export const RESULT_SHORT_LABELS: Record<ResultCode, string> = {
  "1-0": "1–0",
  "0-1": "0–1",
  "0.5-0.5": "½–½",
  bye: "BYE",
  forfeit_w: "0–1F",
  forfeit_b: "1F–0",
  unplayed: "0–0",
};

export interface PairingShape {
  id: string;
  is_bye: boolean;
  white_player_id: string | null;
  black_player_id: string | null;
}

/**
 * Deterministic set of rules that decide whether a given result_code is
 * legal for a pairing. Runs on both client and server (ADR-0002).
 */
export function validateResultForPairing(pairing: PairingShape, code: ResultCode): string | null {
  if (pairing.is_bye) {
    if (code !== "bye" && code !== "unplayed") {
      return "A bye pairing can only carry a bye or unplayed result.";
    }
    return null;
  }
  if (code === "bye") {
    return "Only a bye pairing can carry a bye result.";
  }
  if (!pairing.white_player_id || !pairing.black_player_id) {
    return "A played pairing needs both players before a result can be recorded.";
  }
  return null;
}

export const recordResultSchema = z.object({
  pairing_id: z.guid(),
  result_code: z.enum(RESULT_CODES),
});

export const bulkRecordResultsSchema = z.object({
  round_id: z.guid(),
  results: z.array(recordResultSchema).min(1, "At least one result is required.").max(500),
});

export const clearResultSchema = z.object({
  pairing_id: z.guid(),
});
