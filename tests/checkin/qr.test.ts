// Phase 6.0 Sprint 2 — QR payload parsing.

import { describe, expect, it } from "vitest";

import { buildCompactCheckInQr, parseCheckInQr } from "@/lib/checkin/qr";

const TOKEN = "abc123ABC456_def-789";

describe("parseCheckInQr", () => {
  it("extracts the token from the existing pass URL", () => {
    expect(parseCheckInQr(`https://chess.example.com/status/${TOKEN}`)).toBe(TOKEN);
  });

  it("tolerates a trailing slash and whitespace", () => {
    expect(parseCheckInQr(`  https://chess.example.com/status/${TOKEN}/  `)).toBe(TOKEN);
  });

  it("extracts the token from the compact payload", () => {
    expect(parseCheckInQr(buildCompactCheckInQr(TOKEN))).toBe(TOKEN);
  });

  it("accepts the compact prefix case-insensitively", () => {
    expect(parseCheckInQr(`cmcheck:${TOKEN}`)).toBe(TOKEN);
  });

  it("accepts a bare token", () => {
    expect(parseCheckInQr(TOKEN)).toBe(TOKEN);
  });

  it("rejects unrelated payloads", () => {
    for (const value of [
      "",
      "   ",
      null,
      undefined,
      "https://chess.example.com/tournaments/open-2026",
      "CMCHECK:short",
      "not a token!!",
    ]) {
      expect(parseCheckInQr(value)).toBeNull();
    }
  });
});
