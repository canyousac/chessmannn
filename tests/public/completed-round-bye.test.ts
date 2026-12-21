import { describe, expect, it } from "vitest";
import { buildStandingsReport, isPlayerCell } from "@/lib/reports/tournament-reports";
import { rawFixture, snapshotFixture } from "./fixtures";

// Round 2 completed with a pairing-allocated BYE stored without a results row
// (the Rounds page treats it as automatically 1-0).
function completedRoundWithAutoBye() {
  const raw = rawFixture();
  raw.rounds[0].pairings[0].results = [{ result_code: "1-0", white_score: 1 }];
  raw.rounds[0].pairings[1].results = [{ result_code: "0.5-0.5", white_score: 0.5 }];
  raw.rounds[1].status = "completed";
  raw.rounds[1].pairings[0].results = [{ result_code: "0-1", white_score: 0 }];
  raw.rounds[1].pairings[1].results = null as never;
  return snapshotFixture(raw);
}

const row = (snap: ReturnType<typeof completedRoundWithAutoBye>, name: string) =>
  buildStandingsReport(snap, snap.standings).rows.find(
    (r) => isPlayerCell(r[1]) && r[1].primary.replace(/^=/, "") === name,
  )!;

describe("completed round with an automatic BYE", () => {
  it("shows BYE for the bye player after the round is completed", () => {
    expect(row(completedRoundWithAutoBye(), "Carol")[5]).toBe("BYE");
  });

  it("awards 1 point for the automatic bye", () => {
    const snap = completedRoundWithAutoBye();
    const carol = snap.standings.rows.find((r) => r.player_id === "p3")!;
    expect(carol.score).toBe(1.5);
  });

  it("keeps the completed round's game results visible", () => {
    const snap = completedRoundWithAutoBye();
    const r2 = snap.rounds.find((r) => r.round_number === 2)!;
    expect(r2.pairings[0].result_code).toBe("0-1");
    expect(r2.pairings[1].result_code).toBe("bye");
  });
});
