import { describe, expect, it } from "vitest";
import { retryRead } from "@/lib/errors/query-retry";

describe("read recovery", () => {
  it("retries a temporary network read only once", () => {
    expect(retryRead(0, new TypeError("Failed to fetch"))).toBe(true);
    expect(retryRead(1, new TypeError("Failed to fetch"))).toBe(false);
  });
  it("never retries missing sessions or denied access", () => {
    expect(retryRead(0, new Response(null, { status: 401 }))).toBe(false);
    expect(retryRead(0, { status: 403 })).toBe(false);
    expect(retryRead(0, { code: "42501" })).toBe(false);
  });
  it("does not retry invalid input or integrity conflicts", () => {
    expect(retryRead(0, { statusCode: 400 })).toBe(false);
    expect(retryRead(0, { code: "23505" })).toBe(false);
  });
  it("allows bounded read retries for rate limits and temporary server errors", () => {
    expect(retryRead(0, { status: 429 })).toBe(true);
    expect(retryRead(0, { status: 503 })).toBe(true);
    expect(retryRead(1, { status: 503 })).toBe(false);
  });
});
