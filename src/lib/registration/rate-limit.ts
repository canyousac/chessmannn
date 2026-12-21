// Phase 2.4 — best-effort abuse throttle for anonymous submissions.
//
// The platform exposes no shared rate-limiting primitive, so this is a pure,
// in-process sliding window used as a first line of defence. The authoritative
// guard lives in `public_submit_registration` (SQL), which throttles repeated
// contact details per form regardless of which worker serves the request.

export interface SlidingWindowOptions {
  /** Maximum number of hits allowed inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Cap on tracked keys; the oldest bucket is evicted beyond it. */
  maxKeys?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Milliseconds until the next hit would be allowed (0 when allowed). */
  retryAfterMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly options: SlidingWindowOptions) {
    if (options.limit < 1) throw new RangeError("limit must be >= 1");
    if (options.windowMs < 1) throw new RangeError("windowMs must be >= 1");
  }

  /** Records a hit for `key` and reports whether it is allowed. */
  check(key: string, now: number = Date.now()): RateLimitResult {
    const { limit, windowMs, maxKeys = 5000 } = this.options;
    const cutoff = now - windowMs;
    const recent = (this.hits.get(key) ?? []).filter((stamp) => stamp > cutoff);

    if (recent.length >= limit) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? now;
      return { allowed: false, remaining: 0, retryAfterMs: Math.max(0, oldest + windowMs - now) };
    }

    recent.push(now);
    this.hits.set(key, recent);

    if (this.hits.size > maxKeys) {
      const first = this.hits.keys().next();
      if (!first.done) this.hits.delete(first.value);
    }

    return { allowed: true, remaining: limit - recent.length, retryAfterMs: 0 };
  }

  reset(): void {
    this.hits.clear();
  }
}
