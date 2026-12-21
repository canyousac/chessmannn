// Phase 6 conformance — shared Lichess rate-limit gate (pure, browser-safe).
//
// Official guidance (https://lichess.org/page/api-tips, repeated in the API
// specification): "Only make one request at a time. If you receive an HTTP
// response with a 429 status, please wait a full minute before resuming API
// usage."
//
// Request serialization already exists in each provider module; this module
// supplies the missing half — the back-off. A gate remembers when a 429 was
// seen and refuses local callers until the documented minute has elapsed, so
// ChessManager never adds load while Lichess is rate limiting it.
//
// The gate holds no credentials and performs no I/O. Keys are caller-supplied
// opaque strings (the board client uses a non-reversible token hash) so a
// per-token limit can be honoured without a token ever being stored.

import { LICHESS_RATE_LIMIT_COOLDOWN_MS } from "@/lib/online/pairing";

export interface RateLimitGate {
  /** Milliseconds left before requests may resume for this key. */
  remainingMs(key?: string, now?: number): number;
  /** True while the documented back-off is still running. */
  isCoolingDown(key?: string, now?: number): boolean;
  /** Feeds a provider status back in; only 429 starts a cooldown. */
  noteStatus(status: number, key?: string, now?: number): void;
  /** Test seam — clears one key, or every key when called with none. */
  reset(key?: string): void;
}

export const DEFAULT_RATE_LIMIT_COOLDOWN_MS = LICHESS_RATE_LIMIT_COOLDOWN_MS;

/** A 429 back-off gate, optionally partitioned by key (e.g. per token). */
export function createRateLimitGate(
  cooldownMs: number = DEFAULT_RATE_LIMIT_COOLDOWN_MS,
): RateLimitGate {
  const until = new Map<string, number>();

  function remainingMs(key = "", now: number = Date.now()): number {
    return Math.max(0, (until.get(key) ?? 0) - now);
  }

  return {
    remainingMs,
    isCoolingDown(key = "", now: number = Date.now()) {
      return remainingMs(key, now) > 0;
    },
    noteStatus(status: number, key = "", now: number = Date.now()) {
      if (status === 429) until.set(key, now + cooldownMs);
    },
    reset(key?: string) {
      if (key === undefined) until.clear();
      else until.delete(key);
    },
  };
}
