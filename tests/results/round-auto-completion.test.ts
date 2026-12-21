/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/services/tournament/lifecycle.server", () => ({
  syncTournamentLifecycle: vi.fn(async () => undefined),
}));

import { syncTournamentLifecycle } from "@/services/tournament/lifecycle.server";
import {
  AUTO_COMPLETE_DELAY_MS,
  formatCountdown,
  isAutoCompletionDue,
  isRoundReadyForAutoCompletion,
  playableBoardCounts,
  remainingMs,
} from "@/services/round/auto-completion";
import { completeDueRounds, transitionRoundToCompleted } from "@/services/round/completion.server";

const r = (code: string | null, is_bye = false) => ({
  is_bye,
  result: code ? { result_code: code } : null,
});

/**
 * In-memory model of the database rules in migration 20260950000000:
 * result writes arm/clear the deadline, status changes clear it, and the
 * completion update is conditional on status = 'in_progress'.
 */
function fakeDb(pairings: Array<{ is_bye: boolean; result: { result_code: string } | null }>) {
  let now = 0;
  const round = {
    id: "r1",
    tournament_id: "t1",
    round_number: 1,
    status: "in_progress",
    auto_complete_at: null as string | null,
  };
  const tournament = { current_round: 0 };
  const history: string[] = [];
  const sync = () => {
    if (round.status !== "in_progress") return;
    round.auto_complete_at = isRoundReadyForAutoCompletion(pairings)
      ? (round.auto_complete_at ?? new Date(now + AUTO_COMPLETE_DELAY_MS).toISOString())
      : null;
  };
  const setStatus = (s: string) => {
    if (s !== round.status) round.auto_complete_at = null;
    round.status = s;
  };
  const builder = (table: string) => {
    const filters: Array<(row: typeof round) => boolean> = [];
    let patch: Record<string, unknown> | null = null;
    const api: any = {
      update(p: Record<string, unknown>) {
        patch = p;
        return api;
      },
      select() {
        return api;
      },
      eq(col: string, v: unknown) {
        filters.push((row: any) => row[col] === v);
        return api;
      },
      lte(col: string, v: string) {
        filters.push((row: any) => row[col] !== null && row[col] <= v);
        return api;
      },
      not(col: string) {
        filters.push((row: any) => row[col] !== null);
        return api;
      },
      limit() {
        return api;
      },
      then(res: (v: unknown) => void) {
        if (table === "tournaments") {
          if (patch) Object.assign(tournament, patch);
          return res({ data: null, error: null });
        }
        const match = filters.every((f) => f(round)) ? [round] : [];
        if (patch && match.length) {
          if ("status" in patch) setStatus(patch.status as string);
          if ("auto_complete_at" in patch) round.auto_complete_at = patch.auto_complete_at as null;
        }
        return res({ data: match.map((x) => ({ ...x })), error: null });
      },
    };
    return api;
  };
  const supabase = {
    from: builder,
    rpc: async (fn: string, args: any) => {
      if (fn === "log_history_event") history.push(args._event_type);
      if (fn === "round_ready_for_auto_completion")
        return { data: isRoundReadyForAutoCompletion(pairings), error: null };
      return { data: null, error: null };
    },
  };
  return {
    supabase,
    round,
    tournament,
    history,
    pairings,
    sync,
    setStatus,
    advance: (ms: number) => {
      now += ms;
      vi.setSystemTime(now);
    },
    start: () => {
      vi.useFakeTimers();
      vi.setSystemTime(0);
    },
  };
}

describe("auto-completion readiness", () => {
  it("1. all boards resulted is ready", () => {
    expect(isRoundReadyForAutoCompletion([r("1-0"), r("0.5-0.5")])).toBe(true);
  });
  it("2. a missing result is not ready", () => {
    expect(isRoundReadyForAutoCompletion([r("1-0"), r("0-1"), r(null), r("1-0"), r("1-0")])).toBe(
      false,
    );
  });
  it("3. a bye is never a missing result", () => {
    expect(isRoundReadyForAutoCompletion([r("1-0"), r(null, true)])).toBe(true);
    expect(playableBoardCounts([r("1-0"), r(null, true)])).toEqual({ total: 1, resulted: 1 });
  });
  it("12. forfeits count as valid results", () => {
    expect(isRoundReadyForAutoCompletion([r("forfeit_w"), r("forfeit_b")])).toBe(true);
  });
  it("13. unplayed boards prevent completion", () => {
    expect(isRoundReadyForAutoCompletion([r("1-0"), r("unplayed")])).toBe(false);
    expect(isRoundReadyForAutoCompletion([])).toBe(false);
  });
  it("formats the countdown and never goes negative", () => {
    expect(formatCountdown(AUTO_COMPLETE_DELAY_MS)).toBe("10:00");
    expect(formatCountdown(582_000)).toBe("9:42");
    expect(remainingMs(new Date(1000).toISOString(), 5000)).toBe(0);
  });
});

describe("auto-completion lifecycle", () => {
  it("arms, cancels on removal, re-arms with a fresh window, keeps deadline on refresh", () => {
    const db = fakeDb([r("1-0"), r(null)] as any);
    db.start();
    db.sync();
    expect(db.round.auto_complete_at).toBeNull();
    db.pairings[1] = r("0-1") as any;
    db.sync();
    const first = db.round.auto_complete_at;
    expect(first).toBe(new Date(AUTO_COMPLETE_DELAY_MS).toISOString());
    // 8. refresh / another result write keeps the persisted deadline
    db.advance(60_000);
    db.sync();
    expect(db.round.auto_complete_at).toBe(first);
    // 6. removing a result cancels
    db.pairings[1] = r(null) as any;
    db.sync();
    expect(db.round.auto_complete_at).toBeNull();
    // 7. re-entering creates a new 10-minute window
    db.pairings[1] = r("0-1") as any;
    db.sync();
    expect(db.round.auto_complete_at).toBe(new Date(60_000 + AUTO_COMPLETE_DELAY_MS).toISOString());
    vi.useRealTimers();
  });

  it("5. keep editing cancels the deadline and the round stays in progress", async () => {
    const db = fakeDb([r("1-0")] as any);
    db.start();
    db.sync();
    await db.supabase
      .from("rounds")
      .update({ auto_complete_at: null })
      .eq("id", "r1")
      .eq("status", "in_progress");
    expect(db.round.auto_complete_at).toBeNull();
    expect(db.round.status).toBe("in_progress");
    db.advance(AUTO_COMPLETE_DELAY_MS * 2);
    expect(await completeDueRounds(db.supabase, {})).toBe(0);
    vi.useRealTimers();
  });

  it("9/15/16. deadline passed completes once, advances the round, syncs standings once", async () => {
    vi.mocked(syncTournamentLifecycle).mockClear();
    const db = fakeDb([r("1-0"), r(null, true)] as any);
    db.start();
    db.sync();
    db.advance(AUTO_COMPLETE_DELAY_MS - 1000);
    expect(await completeDueRounds(db.supabase, {})).toBe(0);
    expect(db.tournament.current_round).toBe(0);
    db.advance(2000);
    expect(isAutoCompletionDue(db.round, Date.now())).toBe(true);
    expect(await completeDueRounds(db.supabase, {})).toBe(1);
    expect(db.round.status).toBe("completed");
    expect(db.round.auto_complete_at).toBeNull();
    expect(db.tournament.current_round).toBe(1);
    expect(db.history).toEqual(["round_completed"]);
    expect(syncTournamentLifecycle).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("4/10/11. complete now is immediate; concurrent and repeat attempts transition once", async () => {
    vi.mocked(syncTournamentLifecycle).mockClear();
    const db = fakeDb([r("1-0")] as any);
    db.start();
    db.sync();
    const outcomes = await Promise.all([
      transitionRoundToCompleted(db.supabase, db.round),
      transitionRoundToCompleted(db.supabase, db.round),
      completeDueRounds(db.supabase, {}),
    ]);
    expect(outcomes.filter((o) => typeof o === "object" && o.completed)).toHaveLength(1);
    expect(db.history).toEqual(["round_completed"]);
    expect(syncTournamentLifecycle).toHaveBeenCalledTimes(1);
    // 12. already completed: never re-armed
    db.sync();
    expect(db.round.auto_complete_at).toBeNull();
    expect((await transitionRoundToCompleted(db.supabase, db.round)).completed).toBe(false);
    vi.useRealTimers();
  });

  it("14. unlocking a completed round leaves no stale deadline", async () => {
    const db = fakeDb([r("1-0")] as any);
    db.start();
    db.sync();
    await transitionRoundToCompleted(db.supabase, db.round);
    db.setStatus("in_progress"); // unlockResults
    expect(db.round.auto_complete_at).toBeNull();
    db.advance(AUTO_COMPLETE_DELAY_MS * 3);
    expect(await completeDueRounds(db.supabase, {})).toBe(0);
    expect(db.round.status).toBe("in_progress");
    vi.useRealTimers();
  });
});
