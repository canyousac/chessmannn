import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { shouldFinishTournament } from "@/lib/online/result-sync";
import { finishOnlineTournament, identityMap } from "@/services/online/resultSync.server";

/** Minimal chainable fake recording filters; resolves with the configured rows. */
function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const calls: { table: string; op: string; filters: [string, string, unknown][] }[] = [];
  const from = (table: string) => {
    const call = { table, op: "select", filters: [] as [string, string, unknown][] };
    calls.push(call);
    const q: Record<string, unknown> = {};
    const chain =
      (name: string) =>
      (...args: unknown[]) => {
        if (name === "update") call.op = "update";
        if (["eq", "in", "neq"].includes(name)) call.filters.push([name, String(args[0]), args[1]]);
        return q;
      };
    for (const m of ["select", "update", "eq", "in", "neq"]) q[m] = chain(m);
    q["then"] = (resolve: (v: unknown) => void) => {
      let rows = tables[table] ?? [];
      for (const [op, col, val] of call.filters) {
        rows = rows.filter((r) =>
          op === "eq" ? r[col] === val : op === "in" ? (val as unknown[]).includes(r[col]) : true,
        );
      }
      resolve({ data: rows, error: null });
    };
    return q;
  };
  return { db: { from } as never, calls };
}

describe("Phase 9A — Lichess finished => ChessManager finished", () => {
  it("only online, only when results are final, forward-only", () => {
    expect(shouldFinishTournament("online", "running", true)).toBe(true);
    expect(shouldFinishTournament("online", "registration", true)).toBe(true);
    expect(shouldFinishTournament("online", "running", false)).toBe(false);
    expect(shouldFinishTournament("offline", "running", true)).toBe(false);
    expect(shouldFinishTournament("online", "finished", true)).toBe(false);
    expect(shouldFinishTournament("online", "archived", true)).toBe(false);
  });

  it("update is scoped to online mode and unfinished statuses (idempotent)", async () => {
    const online = { id: "t1", mode: "online", status: "running" };
    const { db, calls } = fakeDb({ tournaments: [online] });
    expect(await finishOnlineTournament(db, "t1")).toBe(true);
    const f = calls[0]!.filters;
    expect(f).toContainEqual(["eq", "mode", "online"]);
    expect(f).toContainEqual(["in", "status", ["draft", "registration", "running"]]);

    const done = fakeDb({ tournaments: [{ id: "t1", mode: "online", status: "finished" }] });
    expect(await finishOnlineTournament(done.db, "t1")).toBe(false);
    const offline = fakeDb({ tournaments: [{ id: "t1", mode: "offline", status: "running" }] });
    expect(await finishOnlineTournament(offline.db, "t1")).toBe(false);
  });

  it("sync finishes the tournament on final results and on the already-final path", () => {
    const src = readFileSync("src/services/online/resultSync.server.ts", "utf8");
    expect(src).toMatch(/if \(report\.resultsFinal\) await finishOnlineTournament/);
    expect(src).toMatch(/results_final\) \{\s*await finishOnlineTournament/);
    const fns = readFileSync("src/services/online/resultSync.functions.ts", "utf8");
    expect(fns).toMatch(/await finishOnlineTournament\(db, data\.tournamentId\)/);
  });

  it("offline lifecycle derivation is untouched", () => {
    const src = readFileSync("src/lib/tournaments/lifecycle.ts", "utf8");
    expect(src).not.toMatch(/online/i);
  });
});

describe("Phase 9B — exact Lichess id identity", () => {
  it("maps only connected accounts of this tournament's participants, by id", async () => {
    const { db } = fakeDb({
      online_tournament_participants: [
        { tournament_id: "t1", profile_id: "p1" },
        { tournament_id: "t1", profile_id: "p2" },
      ],
      player_lichess_accounts: [
        { profile_id: "p1", lichess_user_id: "SivaPullaiah", connection_status: "connected" },
        { profile_id: "p2", lichess_user_id: "gone", connection_status: "disconnected" },
      ],
      profiles: [
        { id: "p1", display_name: "Siva Pullaiah" },
        { id: "p2", display_name: "Other" },
      ],
    });
    const map = await identityMap(db, "t1");
    expect(map.get("sivapullaiah")).toBe("Siva Pullaiah");
    expect(map.has("gone")).toBe(false);
    expect(map.size).toBe(1);
  });

  it("unlinked players render as 'Lichess player · Not linked'", () => {
    const src = readFileSync("src/components/online/OnlineResultsPanel.tsx", "utf8");
    expect(src).toContain('"Lichess player"');
    expect(src).toContain('"Not linked"');
  });
});

import { participantStage, waitingStage, WAITING_LABELS } from "@/lib/online/participation";

describe("Phase 9C — participant stage", () => {
  const base = {
    hasAccount: true,
    lichessConnected: true,
    eligible: true,
    joined: true,
    playing: false,
    gamesCompleted: 0,
    tournamentFinished: false,
  };
  it("walks registered -> completed, never optimistically", () => {
    expect(participantStage({ ...base, hasAccount: false })).toBe("registered");
    expect(participantStage({ ...base, lichessConnected: false })).toBe("registered");
    expect(participantStage({ ...base, eligible: false })).toBe("connected");
    expect(participantStage({ ...base, joined: false })).toBe("eligible");
    expect(participantStage(base)).toBe("joined");
    expect(participantStage({ ...base, playing: true })).toBe("playing");
    expect(participantStage({ ...base, gamesCompleted: 3, tournamentFinished: true })).toBe(
      "completed",
    );
  });
});

describe("Phase 9D — player lifecycle states", () => {
  it("covers waiting, pairing, starting, next game and finished", () => {
    expect(waitingStage("created", false)).toBe("not_started");
    expect(waitingStage("started", false, 0)).toBe("waiting_opponent");
    expect(waitingStage("started", true, 2)).toBe("game_found");
    expect(waitingStage("started", false, 2)).toBe("waiting_next");
    expect(waitingStage("finished", false, 2)).toBe("finished");
    expect(WAITING_LABELS.finished).toBe("Tournament finished");
  });
});
