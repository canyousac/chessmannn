// Duplicate-submission guard for public registration.
//
// Two layers, neither of which touches payment behaviour:
//   1. Client: `createSubmitLock` is a synchronous latch, so a double-click or
//      rapid Enter cannot start a second request before React re-renders the
//      disabled button.
//   2. Server: every submission carries a client-generated `submissionKey`
//      (one per logical attempt). `createSubmissionDeduper` shares the
//      in-flight promise and remembers the receipt for a short window, so a
//      retried request with the same key gets the SAME registration back
//      instead of inserting another one.
//
// Scope: keys are always combined with the form/event scope, never with
// name/email/phone, so a player can still legitimately register for another
// tournament or event (a new attempt gets a new key).
//
// The server cache is per worker instance and best effort; failures are never
// cached, so a genuine retry after an error still submits.

export const SUBMISSION_KEY_PATTERN = /^[A-Za-z0-9-]{16,64}$/;

/** A fresh key for one logical submission attempt. */
export function newSubmissionKey(): string {
  const cryptoRef = globalThis.crypto as Crypto | undefined;
  if (cryptoRef && typeof cryptoRef.randomUUID === "function") return cryptoRef.randomUUID();
  let out = "";
  for (let i = 0; i < 32; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

export interface SubmitLock {
  /** True when the caller acquired the lock and may submit. */
  acquire(): boolean;
  release(): void;
  readonly held: boolean;
}

export function createSubmitLock(): SubmitLock {
  let held = false;
  return {
    acquire() {
      if (held) return false;
      held = true;
      return true;
    },
    release() {
      held = false;
    },
    get held() {
      return held;
    },
  };
}

export interface SubmissionDeduper<T> {
  /**
   * Run `create` once per key. Concurrent calls share the in-flight promise;
   * later calls within the TTL get the stored result. A missing key always runs.
   */
  run(key: string | null | undefined, create: () => Promise<T>): Promise<T>;
  readonly size: number;
}

export function createSubmissionDeduper<T>(
  options: { ttlMs?: number; maxEntries?: number; now?: () => number } = {},
): SubmissionDeduper<T> {
  const ttlMs = options.ttlMs ?? 30 * 60 * 1000;
  const maxEntries = options.maxEntries ?? 5000;
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, { promise: Promise<T>; expiresAt: number }>();

  function sweep() {
    const t = now();
    for (const [key, entry] of entries) if (entry.expiresAt <= t) entries.delete(key);
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  }

  return {
    run(key, create) {
      if (!key) return create();
      sweep();
      const existing = entries.get(key);
      if (existing) return existing.promise;
      const promise = create();
      entries.set(key, { promise, expiresAt: now() + ttlMs });
      promise.catch(() => {
        if (entries.get(key)?.promise === promise) entries.delete(key);
      });
      return promise;
    },
    get size() {
      return entries.size;
    },
  };
}
