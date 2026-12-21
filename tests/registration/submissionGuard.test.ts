import { describe, expect, it, vi } from "vitest";
import {
  SUBMISSION_KEY_PATTERN,
  createSubmissionDeduper,
  createSubmitLock,
  newSubmissionKey,
} from "@/lib/registration/submissionGuard";

type Receipt = { reference: string };

function fakeStore() {
  let seq = 88;
  const rows: Receipt[] = [];
  const insert = vi.fn(async () => {
    seq += 1;
    const row = { reference: `REG-${seq}` };
    rows.push(row);
    return row;
  });
  return { rows, insert };
}

describe("registration submission guard", () => {
  it("same submission cannot create two registrations", async () => {
    const store = fakeStore();
    const dedupe = createSubmissionDeduper<Receipt>();
    const key = "form-a:" + newSubmissionKey();
    const a = await dedupe.run(key, store.insert);
    const b = await dedupe.run(key, store.insert);
    expect(a).toEqual(b);
    expect(store.rows).toHaveLength(1);
  });

  it("rapid duplicate submit shares the in-flight request", async () => {
    const store = fakeStore();
    const dedupe = createSubmissionDeduper<Receipt>();
    const key = "form-a:k1234567890123456";
    const results = await Promise.all([1, 2, 3].map(() => dedupe.run(key, store.insert)));
    expect(new Set(results.map((r) => r.reference)).size).toBe(1);
    expect(store.insert).toHaveBeenCalledTimes(1);
  });

  it("client lock blocks a double-click before re-render", () => {
    const lock = createSubmitLock();
    expect(lock.acquire()).toBe(true);
    expect(lock.acquire()).toBe(false);
    lock.release();
    expect(lock.acquire()).toBe(true);
  });

  it("repeated server request after success returns the stored receipt", async () => {
    const store = fakeStore();
    const dedupe = createSubmissionDeduper<Receipt>();
    const key = "event:open:k1234567890123456";
    await dedupe.run(key, store.insert);
    await new Promise((r) => setTimeout(r, 5));
    await dedupe.run(key, store.insert);
    expect(store.insert).toHaveBeenCalledTimes(1);
  });

  it("retry after payment handoff / PayU redirect reuses the registration", async () => {
    const store = fakeStore();
    const dedupe = createSubmissionDeduper<Receipt>();
    const key = "form-a:payu-attempt-000000001";
    const first = await dedupe.run(key, store.insert); // then redirected to PayU
    const afterBack = await dedupe.run(key, store.insert); // browser back + resend
    const afterReturn = await dedupe.run(key, store.insert); // PayU return retry
    expect(afterBack.reference).toBe(first.reference);
    expect(afterReturn.reference).toBe(first.reference);
    expect(store.rows).toHaveLength(1);
  });

  it("a failed attempt is not cached, so a genuine retry still submits", async () => {
    const dedupe = createSubmissionDeduper<Receipt>();
    const key = "form-a:k1234567890123456";
    await expect(dedupe.run(key, () => Promise.reject(new Error("network")))).rejects.toThrow();
    await expect(dedupe.run(key, async () => ({ reference: "REG-1" }))).resolves.toEqual({
      reference: "REG-1",
    });
  });

  it("legitimate registration for another tournament/event still works", async () => {
    const store = fakeStore();
    const dedupe = createSubmissionDeduper<Receipt>();
    await dedupe.run("form-a:" + newSubmissionKey(), store.insert);
    await dedupe.run("form-b:" + newSubmissionKey(), store.insert);
    await dedupe.run("form-a:" + newSubmissionKey(), store.insert); // new attempt, same form
    expect(store.rows).toHaveLength(3);
  });

  it("submissions without a key behave exactly as before", async () => {
    const store = fakeStore();
    const dedupe = createSubmissionDeduper<Receipt>();
    await dedupe.run(undefined, store.insert);
    await dedupe.run(null, store.insert);
    expect(store.rows).toHaveLength(2);
  });

  it("entries expire after the TTL", async () => {
    let t = 0;
    const store = fakeStore();
    const dedupe = createSubmissionDeduper<Receipt>({ ttlMs: 100, now: () => t });
    await dedupe.run("k", store.insert);
    t = 200;
    await dedupe.run("k", store.insert);
    expect(store.rows).toHaveLength(2);
  });

  it("generated keys match the accepted pattern", () => {
    expect(SUBMISSION_KEY_PATTERN.test(newSubmissionKey())).toBe(true);
  });
});
