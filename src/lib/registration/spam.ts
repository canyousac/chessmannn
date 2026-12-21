// Phase 2.6 — submission abuse guard (pure engine).
//
// Layered, and deliberately additive to what already exists:
//   1. honeypot                     — Phase 2.4, in the public route
//   2. per-worker sliding window    — Phase 2.4, `rate-limit.ts`
//   3. this module                  — fingerprinting, token shape, tiered
//                                     throttle policy and the challenge hook
//   4. SQL contact-detail throttle  — Phase 2.4, authoritative
//
// The challenge hook is a seam for CAPTCHA and nothing more: no provider is
// implemented, and with no verifier registered every submission passes through
// unchanged.

import { SlidingWindowRateLimiter } from "./rate-limit";

/** Public form tokens are 32 hex characters (16 random bytes). */
const TOKEN_PATTERN = /^[0-9a-f]{16,64}$/i;

/** Cheap shape check before any database round trip. */
export function isPlausiblePublicToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_PATTERN.test(token.trim());
}

export interface ThrottleTier {
  name: "burst" | "sustained" | "form";
  limit: number;
  windowMs: number;
}

/**
 * Two per-client tiers plus one per-form tier. The per-form tier bounds a
 * distributed flood that no single client would trip.
 */
export const THROTTLE_TIERS: readonly ThrottleTier[] = Object.freeze([
  { name: "burst", limit: 3, windowMs: 60_000 },
  { name: "sustained", limit: 8, windowMs: 10 * 60_000 },
  { name: "form", limit: 120, windowMs: 10 * 60_000 },
]);

export interface SubmissionIdentity {
  token: string;
  ip: string;
  userAgent?: string | null;
}

/** Stable, non-reversible-enough client key. No PII is used. */
export function submissionFingerprint(identity: SubmissionIdentity): string {
  const agent = (identity.userAgent ?? "").slice(0, 64);
  let hash = 2166136261;
  for (let index = 0; index < agent.length; index += 1) {
    hash ^= agent.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${identity.token}:${identity.ip}:${(hash >>> 0).toString(36)}`;
}

export type SpamRejectionCode = "invalid_token" | "honeypot" | "rate_limited" | "challenge_failed";

export interface SpamVerdict {
  allowed: boolean;
  code: SpamRejectionCode | null;
  /** Milliseconds until a retry could succeed; 0 when not throttled. */
  retryAfterMs: number;
  /** Tier that rejected the request, for logs and tests. */
  tier: ThrottleTier["name"] | null;
}

const ALLOWED: SpamVerdict = Object.freeze({
  allowed: true,
  code: null,
  retryAfterMs: 0,
  tier: null,
});

/**
 * Holds one sliding window per tier. Per-worker by construction — the SQL
 * throttle stays authoritative — but it rejects the cheap floods before they
 * reach the database.
 */
export class SubmissionThrottle {
  private readonly limiters: readonly { tier: ThrottleTier; limiter: SlidingWindowRateLimiter }[];

  constructor(tiers: readonly ThrottleTier[] = THROTTLE_TIERS) {
    this.limiters = tiers.map((tier) => ({
      tier,
      limiter: new SlidingWindowRateLimiter({ limit: tier.limit, windowMs: tier.windowMs }),
    }));
  }

  /** Records one attempt and returns the first tier that refuses it. */
  check(identity: SubmissionIdentity, now: number = Date.now()): SpamVerdict {
    const fingerprint = submissionFingerprint(identity);
    for (const { tier, limiter } of this.limiters) {
      const key = tier.name === "form" ? identity.token : `${tier.name}:${fingerprint}`;
      const result = limiter.check(key, now);
      if (!result.allowed) {
        return {
          allowed: false,
          code: "rate_limited",
          retryAfterMs: result.retryAfterMs,
          tier: tier.name,
        };
      }
    }
    return ALLOWED;
  }

  reset(): void {
    for (const { limiter } of this.limiters) limiter.reset();
  }
}

// ---------------------------------------------------------------------------
// CAPTCHA seam (not implemented in Phase 2.6)
// ---------------------------------------------------------------------------

export interface SpamChallenge {
  /** Provider name, e.g. `turnstile`. */
  provider: string;
  token: string;
}

export interface SpamChallengeVerifier {
  provider: string;
  verify: (challenge: SpamChallenge, identity: SubmissionIdentity) => Promise<boolean>;
}

let verifier: SpamChallengeVerifier | null = null;

/** Registers the (future) CAPTCHA verifier. Phase 2.6 registers none. */
export function registerChallengeVerifier(next: SpamChallengeVerifier | null): void {
  verifier = next;
}

export function challengeRequired(): boolean {
  return verifier !== null;
}

/** Passes through when no verifier is registered — the Phase 2.6 behaviour. */
export async function verifyChallenge(
  challenge: SpamChallenge | null,
  identity: SubmissionIdentity,
): Promise<boolean> {
  if (verifier === null) return true;
  if (challenge === null || challenge.provider !== verifier.provider) return false;
  return verifier.verify(challenge, identity);
}

export interface SubmissionGuardInput {
  identity: SubmissionIdentity;
  /** Hidden field value; anything non-empty is a bot. */
  honeypot?: string | null;
  challenge?: SpamChallenge | null;
  now?: number;
}

/**
 * The single entry point the public write path calls: token shape, honeypot,
 * tiered throttle, then the challenge hook.
 */
export async function evaluateSubmissionGuard(
  throttle: SubmissionThrottle,
  input: SubmissionGuardInput,
): Promise<SpamVerdict> {
  if (!isPlausiblePublicToken(input.identity.token)) {
    return { allowed: false, code: "invalid_token", retryAfterMs: 0, tier: null };
  }
  if ((input.honeypot ?? "").trim() !== "") {
    return { allowed: false, code: "honeypot", retryAfterMs: 0, tier: null };
  }
  const verdict = throttle.check(input.identity, input.now);
  if (!verdict.allowed) return verdict;
  if (!(await verifyChallenge(input.challenge ?? null, input.identity))) {
    return { allowed: false, code: "challenge_failed", retryAfterMs: 0, tier: null };
  }
  return ALLOWED;
}
