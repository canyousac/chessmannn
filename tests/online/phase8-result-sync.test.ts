/**
 * Online Tournaments, Phase 8 — centralized result synchronization.
 *
 * Pins: Lichess-authoritative mapping, idempotency, lease exclusivity,
 * 429 behaviour, catch-up after downtime, cron authorization, and that
 * offline tables and Phase 6/7 code are untouched.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  isFinishedStatus,
  onDemandSyncDue,
  outcomeOf,
  parseGameLine,
  parseStandingLine,
  syncPaths,
  toGameRow,
  tournamentFinished,
} from "@/lib/online/result-sync";
import {
  resetResultSyncState,
  setResultSyncFetch,
  syncIntegration,
  type SyncIntegration,
} from "@/services/online/resultSync.server";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

/* ----------------------------- fake database ----------------------------- */

type Row = Record<string, unknown>;
function fakeDb(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {
    online_tournament_games: [],
    online_tournament_standings: [],
    online_tournament_participants: [],
    player_lichess_accounts: [],
    online_tournament_integrations: [],
    ...seed,
  };
  let lockUntil = 0;
  const writes = { games: 0 };

  function builder(table: string) {
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "update" | "delete" = "select";
    let patch: Row = {};
    let range: [number, number] | null = null;
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), b),
      lt: (c: string, v: string) => (filters.push((r) => String(r[c]) < v), b),
      not: () => b,
      order: () => b,
      limit: () => b,
      range: (a: number, z: number) => ((range = [a, z]), b),
      update: (p: Row) => ((op = "update"), (patch = p), b),
      delete: () => ((op = "delete"), b),
      upsert: (rows: Row[], opts: { onConflict: string }) => {
        const keys = opts.onConflict.split(",");
        for (const row of rows) {
          const t = tables[table]!;
          const i = t.findIndex((r) => keys.every((k) => r[k] === row[k]));
          if (i >= 0) t[i] = { ...t[i], ...row };
          else t.push({ ...row });
          if (table === "online_tournament_games") writes.games++;
        }
        return Promise.resolve({ error: null });
      },
      maybeSingle: () => Promise.resolve({ data: exec()[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) =>
        Promise.resolve({ data: exec(), error: null }).then(res),
    };
    function exec(): Row[] {
      const t = tables[table]!;
      const match = t.filter((r) => filters.every((f) => f(r)));
      if (op === "update") match.forEach((r) => Object.assign(r, patch));
      if (op === "delete") tables[table] = t.filter((r) => !match.includes(r));
      return range ? match.slice(range[0], range[1] + 1) : match;
    }
    return b;
  }

  const db = {
    from: (t: string) => builder(t),
    rpc: async () => {
      if (lockUntil > Date.now()) return { data: false, error: null };
      lockUntil = Date.now() + 120_000;
      return { data: true, error: null };
    },
  };
  return {
    db: db as unknown as SupabaseClient,
    tables,
    writes,
    release: () => (lockUntil = 0),
  };
}

/* ------------------------------ fake Lichess ----------------------------- */

const g = (id: string, status: string, winner?: "white" | "black") =>
  JSON.stringify({
    id,
    status,
    winner,
    rated: true,
    createdAt: 1_700_000_000_000,
    players: {
      white: { user: { id: "alice", name: "Alice" } },
      black: { user: { id: "bob", name: "Bob" } },
    },
    arenaTour: { id: "arena123" },
  });

function lichess(opts: { finished?: boolean; games: string[]; status429?: boolean }) {
  const calls: string[] = [];
  const f = (async (url: string | URL | Request) => {
    const u = String(url);
    calls.push(u);
    if (opts.status429) return new Response("", { status: 429 });
    if (u.includes("/games") || u.includes("/export/_ids"))
      return new Response(opts.games.join("\n") + "\n", { status: 200 });
    if (u.endsWith("/results"))
      return new Response(
        [
          JSON.stringify({ rank: 1, score: 4, rating: 1800, username: "Alice", performance: 1900 }),
          JSON.stringify({ rank: 2, score: 0, rating: 1700, username: "Bob", performance: 1600 }),
        ].join("\n"),
      );
    return Response.json({ isStarted: true, isFinished: opts.finished ?? false });
  }) as typeof fetch;
  return { f, calls };
}

const integration = (over: Partial<SyncIntegration> = {}): SyncIntegration => ({
  id: "i1",
  tournament_id: "t1",
  external_tournament_id: "arena123",
  external_tournament_type: "arena",
  metadata: {},
  results_final: false,
  last_synced_at: null,
  ...over,
});

beforeEach(() => resetResultSyncState());
afterEach(() => setResultSyncFetch(null));

/* --------------------------------- tests --------------------------------- */

describe("Phase 8 pure rules", () => {
  it("maps outcomes strictly from Lichess status/winner", () => {
    expect(outcomeOf("mate", "white")).toBe("white");
    expect(outcomeOf("resign", "black")).toBe("black");
    expect(outcomeOf("outoftime", "white")).toBe("white");
    expect(outcomeOf("timeout", "black")).toBe("black");
    expect(outcomeOf("draw", undefined)).toBe("draw");
    expect(outcomeOf("stalemate", undefined)).toBe("draw");
    expect(outcomeOf("outoftime", undefined)).toBe("draw");
    expect(outcomeOf("aborted", undefined)).toBe("void");
    expect(outcomeOf("noStart", "white")).toBe("void");
    expect(outcomeOf("started", undefined)).toBe("pending");
    expect(isFinishedStatus("created")).toBe(false);
  });

  it("parses games and rejects junk lines", () => {
    expect(parseGameLine("")).toBeNull();
    expect(parseGameLine("{not json")).toBeNull();
    expect(parseGameLine(JSON.stringify({ id: "bad", status: "mate" }))).toBeNull();
    const row = toGameRow(parseGameLine(g("AbCd1234", "mate", "white"))!);
    expect(row).toMatchObject({ outcome: "white", finished: true, white_lichess_user_id: "alice" });
  });

  it("parses arena and swiss standings per the official schema", () => {
    expect(
      parseStandingLine(JSON.stringify({ rank: 1, score: 7, username: "X" }), "arena"),
    ).toMatchObject({
      score: 7,
      lichess_username_key: "x",
    });
    expect(
      parseStandingLine(
        JSON.stringify({ rank: 2, points: 2.5, tieBreak: 6.5, username: "Y", absent: true }),
        "swiss",
      ),
    ).toMatchObject({ score: 2.5, tie_break: 6.5, absent: true });
  });

  it("uses only official endpoints", () => {
    expect(syncPaths("arena", "a1").games).toMatch(/^\/api\/tournament\/a1\/games\?/);
    expect(syncPaths("swiss", "s1").results).toBe("/api/swiss/s1/results");
    expect(tournamentFinished("swiss", { status: "finished" })).toBe(true);
    expect(tournamentFinished("arena", { isFinished: true })).toBe(true);
  });

  it("throttles on-demand sync", () => {
    expect(onDemandSyncDue(null)).toBe(true);
    expect(onDemandSyncDue(new Date().toISOString())).toBe(false);
  });
});

describe("Phase 8 sync routine", () => {
  it("syncs finished games with nobody online and is idempotent", async () => {
    const f = fakeDb();
    const lc = lichess({ games: [g("AAAAAAA1", "mate", "white"), g("AAAAAAA2", "draw")] });
    setResultSyncFetch(lc.f);
    const r1 = await syncIntegration(integration(), { db: f.db });
    expect(r1.error).toBeUndefined();
    expect(f.tables.online_tournament_games).toHaveLength(2);
    expect(f.tables.online_tournament_standings).toHaveLength(2);
    const writes = f.writes.games;

    f.release();
    await syncIntegration(integration(), { db: f.db });
    expect(f.tables.online_tournament_games).toHaveLength(2);
    expect(f.writes.games).toBe(writes); // no rewrite of unchanged games
  });

  it("refreshes a game seen in progress once it finishes", async () => {
    const f = fakeDb();
    setResultSyncFetch(lichess({ games: [g("BBBBBBB1", "started")] }).f);
    await syncIntegration(integration(), { db: f.db });
    expect(f.tables.online_tournament_games[0]).toMatchObject({
      outcome: "pending",
      finished: false,
    });
    f.release();
    const lc = lichess({ games: [g("BBBBBBB1", "resign", "black")] });
    setResultSyncFetch(lc.f);
    await syncIntegration(integration(), { db: f.db });
    expect(f.tables.online_tournament_games[0]).toMatchObject({ outcome: "black", finished: true });
    expect(lc.calls.some((c) => c.includes("/api/games/export/_ids"))).toBe(false); // already in export
  });

  it("never overlaps: a held lease skips the run", async () => {
    const f = fakeDb();
    setResultSyncFetch(lichess({ games: [] }).f);
    await syncIntegration(integration(), { db: f.db });
    const r = await syncIntegration(integration(), { db: f.db });
    expect(r.skipped).toBe("lease_held");
  });

  it("stops on 429 and records it", async () => {
    const f = fakeDb({ online_tournament_integrations: [{ id: "i1" }] });
    setResultSyncFetch(lichess({ games: [], status429: true }).f);
    const r = await syncIntegration(integration(), { db: f.db });
    expect(r.error).toBe("rate_limited");
    expect(f.tables.online_tournament_integrations[0]).toMatchObject({
      last_sync_error: "rate_limited",
      sync_lock_until: null,
    });
  });

  it("finalizes after a finished tournament's per-player reconciliation", async () => {
    const f = fakeDb({ online_tournament_integrations: [{ id: "i1" }] });
    const lc = lichess({ finished: true, games: [g("CCCCCCC1", "mate", "white")] });
    setResultSyncFetch(lc.f);
    const r = await syncIntegration(integration(), { db: f.db });
    expect(r.resultsFinal).toBe(true);
    expect(lc.calls.filter((c) => c.includes("player=")).length).toBe(2);
    expect(f.tables.online_tournament_standings.every((s) => s["is_final"] === true)).toBe(true);
    const again = await syncIntegration(integration({ results_final: true }), { db: f.db });
    expect(again.skipped).toBe("final");
  });

  it("ignores games from another tournament", async () => {
    const f = fakeDb();
    const other = JSON.stringify({
      ...JSON.parse(g("DDDDDDD1", "mate", "white")),
      arenaTour: { id: "zzz" },
    });
    setResultSyncFetch(lichess({ games: [other] }).f);
    await syncIntegration(integration(), { db: f.db });
    expect(f.tables.online_tournament_games).toHaveLength(0);
  });
});

describe("Phase 8 boundaries", () => {
  const migration = read("db/migrations/20260883000000_online_result_sync.sql");
  const route = read("src/routes/api/public/online-sync.ts");
  const server = read("src/services/online/resultSync.server.ts");

  it("migration grants, enables RLS, and has no browser write policy", () => {
    for (const t of ["online_tournament_games", "online_tournament_standings"]) {
      expect(migration).toContain(`grant all on public.${t} to service_role`);
      expect(migration).toContain(`alter table public.${t} enable row level security`);
    }
    expect(migration).not.toMatch(/for (insert|update|delete)/);
    expect(migration).toContain("lichess_game_id text not null unique");
    expect(migration).not.toMatch(/alter table public\.(results|pairings|rounds)\b/);
  });

  it("cron route requires CRON_SECRET with a constant-time compare", () => {
    expect(route).toContain("CRON_SECRET");
    expect(route).toContain("timingSafeEqual");
  });

  it("no tokens, no board stream, no Realtime in the sync", () => {
    expect(server).not.toMatch(/access_token|decrypt|Authorization/);
    expect(server).not.toMatch(/board\/game\/stream|stream\/event|realtime|channel\(/i);
  });
});
