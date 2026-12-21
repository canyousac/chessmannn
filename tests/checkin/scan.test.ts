// Phase 6.0 Sprint 2 — scan validation rules and the attendance write.

import { describe, expect, it, vi } from "vitest";

import { evaluateScanCandidate, type ScanCandidate } from "@/lib/checkin/scan";
import { performCheckIn, resolveScan } from "@/services/checkin/checkin.scan.server";

const TOURNAMENT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_TOURNAMENT_ID = "22222222-2222-4222-8222-222222222222";
const REGISTRATION_ID = "33333333-3333-4333-8333-333333333333";
const USER_ID = "44444444-4444-4444-8444-444444444444";
const TOKEN = "tok_abcdefghijklmnop";

function candidate(overrides: Partial<ScanCandidate> = {}): ScanCandidate {
  return {
    player: {
      registration_id: REGISTRATION_ID,
      full_name: "Ada Lovelace",
      registration_number: "REG-001",
      tournament_name: "City Open",
      category: "U16",
      rating: 1820,
      payment_status: "approved",
      status: "approved",
    },
    tournament_id: TOURNAMENT_ID,
    payment_status: "approved",
    attendance: null,
    checked_in: false,
    ...overrides,
  };
}

describe("evaluateScanCandidate", () => {
  it("allows a confirmed, paid registration", () => {
    expect(evaluateScanCandidate(candidate(), TOURNAMENT_ID).kind).toBe("ready");
  });

  it("allows a free registration with no payment record", () => {
    const outcome = evaluateScanCandidate(
      candidate({ payment_status: null, player: { ...candidate().player, payment_status: null } }),
      TOURNAMENT_ID,
    );
    expect(outcome.kind).toBe("ready");
  });

  it("rejects a pass from another tournament", () => {
    const outcome = evaluateScanCandidate(
      candidate({ tournament_id: OTHER_TOURNAMENT_ID }),
      TOURNAMENT_ID,
    );
    expect(outcome).toMatchObject({ kind: "error", reason: "wrong_tournament" });
  });

  it("rejects cancelled registrations", () => {
    const outcome = evaluateScanCandidate(
      candidate({ player: { ...candidate().player, status: "cancelled" } }),
      TOURNAMENT_ID,
    );
    expect(outcome).toMatchObject({ kind: "error", reason: "cancelled" });
  });

  it("rejects unconfirmed registrations", () => {
    const outcome = evaluateScanCandidate(
      candidate({ player: { ...candidate().player, status: "pending" } }),
      TOURNAMENT_ID,
    );
    expect(outcome).toMatchObject({ kind: "error", reason: "not_confirmed" });
  });

  it("rejects unpaid registrations", () => {
    const outcome = evaluateScanCandidate(candidate({ payment_status: "pending" }), TOURNAMENT_ID);
    expect(outcome).toMatchObject({ kind: "error", reason: "payment_pending" });
  });

  it("reports duplicates instead of a second check-in", () => {
    const outcome = evaluateScanCandidate(
      candidate({
        checked_in: true,
        attendance: {
          checked_in_at: "2026-03-01T08:00:00Z",
          checked_in_by_self: true,
          method: "qr",
        },
      }),
      TOURNAMENT_ID,
    );
    expect(outcome).toMatchObject({
      kind: "already_checked_in",
      attendance: { checked_in_by_self: true, method: "qr" },
    });
  });
});

interface StubRow {
  id: string;
  organization_id: string;
  tournament_id: string;
  full_name: string;
  registration_number: string | null;
  rating: number | null;
  status: string;
  answers: Record<string, unknown> | null;
  registration_payments: { status: string }[];
  registration_checkins: {
    checked_in: boolean;
    checked_in_at: string | null;
    checked_in_by: string | null;
    method: string | null;
  }[];
  tournaments: { name: string };
}

function stubRow(overrides: Partial<StubRow> = {}): StubRow {
  return {
    id: REGISTRATION_ID,
    organization_id: "55555555-5555-4555-8555-555555555555",
    tournament_id: TOURNAMENT_ID,
    full_name: "Ada Lovelace",
    registration_number: "REG-001",
    rating: 1820,
    status: "approved",
    answers: { category: "U16" },
    registration_payments: [{ status: "approved" }],
    registration_checkins: [
      { checked_in: false, checked_in_at: null, checked_in_by: null, method: null },
    ],
    tournaments: { name: "City Open" },
    ...overrides,
  };
}

function stubSupabase(row: StubRow | null) {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const client = {
    from: (table: string) => {
      if (table === "registration_checkins") return { upsert };
      return {
        select: () => ({
          eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }),
        }),
      };
    },
  };
  return { client: client as never, upsert };
}

describe("resolveScan", () => {
  it("rejects a payload that is not a pass", async () => {
    const { client } = stubSupabase(stubRow());
    const outcome = await resolveScan(
      client,
      { tournament_id: TOURNAMENT_ID, payload: "hello world" },
      USER_ID,
    );
    expect(outcome).toMatchObject({ kind: "error", reason: "invalid_qr" });
  });

  it("reports an unknown token", async () => {
    const { client } = stubSupabase(null);
    const outcome = await resolveScan(
      client,
      { tournament_id: TOURNAMENT_ID, payload: `CMCHECK:${TOKEN}` },
      USER_ID,
    );
    expect(outcome).toMatchObject({ kind: "error", reason: "unknown_token" });
  });

  it("previews a valid pass scanned from the existing URL format", async () => {
    const { client } = stubSupabase(stubRow());
    const outcome = await resolveScan(
      client,
      { tournament_id: TOURNAMENT_ID, payload: `https://chess.example.com/status/${TOKEN}` },
      USER_ID,
    );
    expect(outcome).toMatchObject({
      kind: "ready",
      player: { full_name: "Ada Lovelace", category: "U16", payment_status: "approved" },
    });
  });

  it("blocks a pass from another tournament", async () => {
    const { client } = stubSupabase(stubRow({ tournament_id: OTHER_TOURNAMENT_ID }));
    const outcome = await resolveScan(
      client,
      { tournament_id: TOURNAMENT_ID, payload: `CMCHECK:${TOKEN}` },
      USER_ID,
    );
    expect(outcome).toMatchObject({ kind: "error", reason: "wrong_tournament" });
  });
});

describe("performCheckIn", () => {
  it("writes attendance once and returns the confirmation", async () => {
    const { client, upsert } = stubSupabase(stubRow());
    const outcome = await performCheckIn(
      client,
      { tournament_id: TOURNAMENT_ID, registration_id: REGISTRATION_ID, method: "qr" },
      USER_ID,
    );
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0]?.[0]).toMatchObject({
      registration_id: REGISTRATION_ID,
      checked_in: true,
      checked_in_by: USER_ID,
      method: "qr",
    });
    expect(outcome).toMatchObject({ kind: "already_checked_in" });
  });

  it("does not write a second record for a duplicate scan", async () => {
    const { client, upsert } = stubSupabase(
      stubRow({
        registration_checkins: [
          {
            checked_in: true,
            checked_in_at: "2026-03-01T08:00:00Z",
            checked_in_by: USER_ID,
            method: "qr",
          },
        ],
      }),
    );
    const outcome = await performCheckIn(
      client,
      { tournament_id: TOURNAMENT_ID, registration_id: REGISTRATION_ID, method: "qr" },
      USER_ID,
    );
    expect(upsert).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ kind: "already_checked_in" });
  });

  it("refuses to check in an unpaid registration", async () => {
    const { client, upsert } = stubSupabase(
      stubRow({ registration_payments: [{ status: "pending" }] }),
    );
    const outcome = await performCheckIn(
      client,
      { tournament_id: TOURNAMENT_ID, registration_id: REGISTRATION_ID, method: "qr" },
      USER_ID,
    );
    expect(upsert).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ kind: "error", reason: "payment_pending" });
  });
});
