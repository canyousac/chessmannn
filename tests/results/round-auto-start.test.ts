import { afterEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { roundStartDeadline, roundStartMinutesSchema } from "@/services/round/auto-start";

vi.mock("@/services/tournament/lifecycle.server", () => ({
  syncTournamentLifecycle: vi.fn(async () => undefined),
}));
import { startDueRounds, transitionRoundToStarted } from "@/services/round/start.server";

const published = "2026-10-27T11:00:00.000Z";
afterEach(() => vi.useRealTimers());

function fakeDb() {
  const round: Record<string, unknown> = {
    id: "r1",
    tournament_id: "t1",
    round_number: 1,
    status: "paired",
    published_at: published,
    auto_start_at: roundStartDeadline(published, 5),
  };
  const tournament = { current_round: 0 };
  let transitions = 0;
  const from = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let patch: Record<string, unknown> | undefined;
    const api = {
      update(value: Record<string, unknown>) {
        patch = value;
        return api;
      },
      select() {
        return api;
      },
      eq(key: string, value: unknown) {
        filters.push((row) => row[key] === value);
        return api;
      },
      not(key: string) {
        filters.push((row) => row[key] !== null);
        return api;
      },
      lte(key: string, value: string) {
        filters.push((row) => typeof row[key] === "string" && String(row[key]) <= value);
        return api;
      },
      order() {
        return api;
      },
      limit() {
        return api;
      },
      then(resolve: (value: unknown) => void) {
        if (table === "tournaments") {
          Object.assign(tournament, patch);
          return resolve({ error: null });
        }
        const matches = filters.every((filter) => filter(round));
        if (matches && patch) {
          Object.assign(round, patch);
          if (patch.status === "in_progress") {
            round.auto_start_at = null;
            transitions += 1;
          }
        }
        return resolve({ data: matches ? [{ ...round }] : [], error: null });
      },
    };
    return api;
  };
  return {
    supabase: { from } as unknown as SupabaseClient,
    round,
    tournament,
    transitions: () => transitions,
  };
}

describe("published round start scheduling", () => {
  it("starts five minutes after publication", () => {
    expect(roundStartDeadline(published, 5)).toBe("2026-10-27T11:05:00.000Z");
  });
  it("starts ten minutes after publication", () => {
    expect(roundStartDeadline(published, 10)).toBe("2026-10-27T11:10:00.000Z");
  });
  it("accepts custom whole minutes after publication", () => {
    expect(roundStartDeadline(published, 17)).toBe("2026-10-27T11:17:00.000Z");
  });
  it("rejects invalid delays", () => {
    for (const value of [0, -1, 1.5, NaN, Infinity, 10081])
      expect(roundStartMinutesSchema.safeParse(value).success).toBe(false);
  });
  it("does not start before the deadline, starts overdue rounds once", async () => {
    const db = fakeDb();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-27T11:04:59Z"));
    expect(await startDueRounds(db.supabase)).toBe(0);
    vi.setSystemTime(new Date("2026-10-27T11:05:00Z"));
    expect(await startDueRounds(db.supabase)).toBe(1);
    expect(await startDueRounds(db.supabase)).toBe(0);
    expect(db.round.status).toBe("in_progress");
    expect(db.round.auto_start_at).toBeNull();
    expect(db.tournament.current_round).toBe(1);
  });
  it("manual start works before the timer and concurrent starts transition once", async () => {
    const db = fakeDb();
    const round = { id: "r1", tournament_id: "t1", round_number: 1 };
    const outcomes = await Promise.all([
      transitionRoundToStarted(db.supabase, round),
      transitionRoundToStarted(db.supabase, round),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(db.transitions()).toBe(1);
    expect(db.round.auto_start_at).toBeNull();
  });
  it("cancelled and unpublished rounds never start automatically", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-27T12:00:00Z"));
    const cancelled = fakeDb();
    cancelled.round.auto_start_at = null;
    expect(await startDueRounds(cancelled.supabase)).toBe(0);
    const unpublished = fakeDb();
    unpublished.round.published_at = null;
    expect(await startDueRounds(unpublished.supabase)).toBe(0);
  });
  it("denied round permissions prevent automatic transitions", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-27T12:00:00Z"));
    const db = fakeDb();
    expect(
      await startDueRounds(db.supabase, "t1", async () => {
        throw new Error("Forbidden");
      }),
    ).toBe(0);
    expect(db.round.status).toBe("paired");
  });
  it("migration clears stale timers on manual start, undo publish, and republish; rollback runs", async () => {
    const db = new PGlite();
    try {
      await db.exec(
        "create role anon; create role authenticated; create table public.rounds (id int primary key, status text, published_at timestamptz); insert into public.rounds values (1, 'paired', '2026-10-27T11:00:00Z');",
      );
      await db.exec(readFileSync("db/migrations/20261027000000_round_auto_start.sql", "utf8"));
      const deadline = "2026-10-27T11:05:00Z";
      await db.query("update public.rounds set auto_start_at=$1 where id=1", [deadline]);
      expect(
        (
          await db.query<{ auto_start_at: Date | null }>(
            "select auto_start_at from public.rounds where id=1",
          )
        ).rows[0]?.auto_start_at,
      ).not.toBeNull();
      for (const change of [
        "status='in_progress'",
        "published_at=null",
        "published_at='2026-10-27T11:01:00Z'",
      ]) {
        await db.exec(
          "update public.rounds set status='paired', published_at='2026-10-27T11:00:00Z' where id=1",
        );
        await db.query("update public.rounds set auto_start_at=$1 where id=1", [deadline]);
        await db.exec(`update public.rounds set ${change} where id=1`);
        expect(
          (
            await db.query<{ auto_start_at: Date | null }>(
              "select auto_start_at from public.rounds where id=1",
            )
          ).rows[0]?.auto_start_at,
        ).toBeNull();
      }
      await db.exec(readFileSync("db/rollbacks/20261027000000_round_auto_start.sql", "utf8"));
      expect(
        (
          await db.query(
            "select column_name from information_schema.columns where table_name='rounds' and column_name='auto_start_at'",
          )
        ).rows,
      ).toHaveLength(0);
    } finally {
      await db.close();
    }
  });
});
