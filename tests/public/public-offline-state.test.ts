import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeVisibilityState, fetchVisibilityState } from "@/services/public/visibility";
import { offlineCopy } from "@/components/public/PublicOfflineState";

const MIGRATION = readFileSync("db/migrations/20260873000000_public_visibility_state.sql", "utf8");

/** Minimal stand-in for the Supabase client's rpc surface. */
function rpcClient(data: unknown, error: unknown = null) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  return {
    calls,
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve({ data, error });
    },
  };
}

describe("visibility state normalization", () => {
  it("accepts only the three known states", () => {
    expect(normalizeVisibilityState("online")).toBe("online");
    expect(normalizeVisibilityState("offline")).toBe("offline");
    expect(normalizeVisibilityState("missing")).toBe("missing");
  });

  it("rejects anything else so callers keep their existing behaviour", () => {
    for (const value of [null, undefined, "", "ONLINE", 1, {}, ["online"]]) {
      expect(normalizeVisibilityState(value)).toBeNull();
    }
  });
});

describe("fetchVisibilityState", () => {
  it.each(["online", "offline", "missing"] as const)("passes through %s", async (state) => {
    const client = rpcClient(state);
    await expect(fetchVisibilityState(client, "event", "spring-open")).resolves.toBe(state);
    expect(client.calls).toEqual([
      { fn: "public_visibility_state", args: { _entity: "event", _slug: "spring-open" } },
    ]);
  });

  it("asks about the right entity for tournaments", async () => {
    const client = rpcClient("offline");
    await expect(fetchVisibilityState(client, "tournament", "u12")).resolves.toBe("offline");
    expect(client.calls[0]?.args).toEqual({ _entity: "tournament", _slug: "u12" });
  });

  it("degrades to null when the function is unavailable", async () => {
    const client = rpcClient(null, { message: "function does not exist" });
    await expect(fetchVisibilityState(client, "event", "x")).resolves.toBeNull();
  });
});

describe("offline copy", () => {
  it("is entity specific and free of error language", () => {
    const event = offlineCopy("event");
    const tournament = offlineCopy("tournament");
    expect(event.heading).not.toBe(tournament.heading);
    expect(event.heading).toMatch(/event/i);
    expect(tournament.heading).toMatch(/tournament/i);
    for (const copy of [event, tournament]) {
      const text = `${copy.heading} ${copy.body} ${copy.note}`;
      expect(text).not.toMatch(/404|error|not found|forbidden|denied/i);
    }
  });
});

describe("visibility migration", () => {
  it("exposes only the state word and grants public execution", () => {
    expect(MIGRATION).toMatch(/create or replace function public\.public_visibility_state/);
    expect(MIGRATION).toMatch(/security definer/);
    expect(MIGRATION).toMatch(/set search_path = public/);
    expect(MIGRATION).toMatch(
      /grant execute on function public\.public_visibility_state\(text, text\) to anon;/,
    );
  });

  it("uses each entity's existing source of truth", () => {
    expect(MIGRATION).toMatch(/e\.status <> 'draft'/);
    expect(MIGRATION).toMatch(/t\.is_public/);
  });

  it("adds no schema or policy changes", () => {
    expect(MIGRATION).not.toMatch(/alter table|create table|create policy|drop policy|add column/i);
  });
});
