import { describe, expect, it } from "vitest";
import {
  buildTournamentChannelPlan,
  isLiveStatus,
  pollIntervalFor,
} from "@/lib/realtime/channel-plan";

describe("realtime channel plan", () => {
  const plan = buildTournamentChannelPlan("t1");

  it("uses one channel scoped to the tournament", () => {
    expect(plan.channelName).toBe("public-tournament:t1");
    expect(buildTournamentChannelPlan("t2").channelName).not.toBe(plan.channelName);
  });

  it("subscribes to the minimum set of tables", () => {
    expect(plan.subscriptions.map((s) => s.table)).toEqual(["rounds", "results"]);
    expect(plan.subscriptions.some((s) => s.table === "pairings")).toBe(false);
  });

  it("filters rounds server-side by tournament", () => {
    const rounds = plan.subscriptions.find((s) => s.table === "rounds");
    expect(rounds?.filter).toBe("tournament_id=eq.t1");
  });

  it("coalesces bursts of result entry", () => {
    expect(plan.debounceMs).toBeGreaterThan(0);
  });
});

describe("live window", () => {
  it("only treats running tournaments as live", () => {
    expect(isLiveStatus("running")).toBe(true);
    for (const status of ["draft", "registration", "completed", "archived"] as const) {
      expect(isLiveStatus(status)).toBe(false);
    }
  });
});

describe("poll fallback", () => {
  it("does not poll finished or hidden tabs", () => {
    expect(pollIntervalFor("completed", false)).toBe(false);
    expect(pollIntervalFor("running", false, false)).toBe(false);
  });

  it("polls during registration so newly added players appear", () => {
    expect(pollIntervalFor("registration", false)).toBe(10_000);
  });

  it("polls faster when realtime is unavailable", () => {
    const withSocket = pollIntervalFor("running", true);
    const withoutSocket = pollIntervalFor("running", false);
    expect(withoutSocket).toBeLessThan(withSocket as number);
  });
});
