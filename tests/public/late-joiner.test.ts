import { describe, expect, it } from "vitest";
import {
  buildStandingsReport,
  isPlayerCell,
  NOT_PAIRED_LABEL,
} from "@/lib/reports/tournament-reports";
import { rawFixture, snapshotFixture } from "./fixtures";

function lateJoinerSnapshot() {
  const raw = rawFixture();
  raw.rounds[0].pairings[0].results = [{ result_code: "1-0", white_score: 1 }];
  raw.rounds[0].pairings[1].results = [{ result_code: "0.5-0.5", white_score: 0.5 }];
  raw.players.push({ id: "p5", name: "Eve", rating: 1700, federation: null });
  raw.enrollments.push({ player_id: "p5", seed: 5, is_active: true });
  return snapshotFixture(raw);
}

describe("late joiner round display", () => {
  it("shows Not paired with 0 points for a round played before joining", () => {
    const snap = lateJoinerSnapshot();
    const report = buildStandingsReport(snap, snap.standings);
    const eve = report.rows.find((r) => isPlayerCell(r[1]) && r[1].primary === "Eve")!;
    expect(eve[4]).toBe(NOT_PAIRED_LABEL);
    expect(eve[2]).toBe("0");
    expect(snap.standings.rows.find((r) => r.player_id === "p5")!.score).toBe(0);
  });

  it("keeps an actual bye labelled BYE, distinct from Not paired", () => {
    const snap = lateJoinerSnapshot();
    const report = buildStandingsReport(snap, snap.standings);
    const carol = report.rows.find((r) => isPlayerCell(r[1]) && r[1].primary === "=Carol")!;
    expect(carol[5]).toBe("BYE");
  });

  it("leaves unscheduled rounds blank", () => {
    const snap = lateJoinerSnapshot();
    const report = buildStandingsReport(snap, snap.standings);
    const eve = report.rows.find((r) => isPlayerCell(r[1]) && r[1].primary === "Eve")!;
    expect(eve[6]).toBe("");
  });
});
