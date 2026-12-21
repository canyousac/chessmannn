import { describe, expect, it } from "vitest";
import { rawFixture, snapshotFixture } from "../public/fixtures";
import { buildClubReport, reportCellText } from "@/lib/reports/tournament-reports";
import { playerRecords } from "@/lib/export/tournament-export";
import {
  DEFAULT_TOURNAMENT_PLAYER_FIELDS,
  getPublicPlayerFieldVisibility,
  resolveTournamentPlayerFields,
  usesCheckInDisplay,
} from "@/lib/tournaments/player-fields";
import type { RawPublicTournamentData } from "@/services/public/public.types";

const CHECK_INS: RawPublicTournamentData["checkInDisplay"] = [
  {
    player_id: "p1",
    checked_in: true,
    checked_in_at: "2026-08-09T15:12:00.000Z",
    method: "qr",
  },
  { player_id: "p2", checked_in: false, checked_in_at: null, method: null },
];

function snapshotWith(fields: string[] | null, tournamentId = "t1") {
  const raw = rawFixture({
    playerFields: fields,
    checkInDisplay: CHECK_INS,
  });
  raw.tournament = { ...raw.tournament, id: tournamentId };
  return snapshotFixture(raw);
}

function headers(fields: string[] | null): string[] {
  return buildClubReport(snapshotWith(fields)).columns.map((c) => c.label);
}

function cell(fields: string[] | null, playerIndex: number, column: string): string {
  const table = buildClubReport(snapshotWith(fields));
  const idx = table.columns.findIndex((c) => c.label === column);
  return reportCellText(table.rows[playerIndex][idx]);
}

const ALL = ["check_in_status", "checked_in_time", "check_in_method"];

describe("check-in display configuration", () => {
  it("defaults OFF: existing tournaments expose no check-in columns", () => {
    expect(usesCheckInDisplay([...DEFAULT_TOURNAMENT_PLAYER_FIELDS])).toBe(false);
    expect(usesCheckInDisplay(resolveTournamentPlayerFields({ explicit: null }))).toBe(false);
    expect(
      usesCheckInDisplay(
        resolveTournamentPlayerFields({ formFieldTypes: ["rating", "federation", "club"] }),
      ),
    ).toBe(false);
    const v = getPublicPlayerFieldVisibility(null);
    expect([v.checkInStatus, v.checkedInTime, v.checkInMethod]).toEqual([false, false, false]);
  });

  it("check-in status ON adds the column, OFF removes it", () => {
    expect(headers(["rating", "check_in_status"])).toContain("Check-in status");
    expect(headers(["rating"])).not.toContain("Check-in status");
  });

  it("checked-in time ON adds the column, OFF removes it", () => {
    expect(headers(["checked_in_time"])).toContain("Checked-in time");
    expect(headers(["rating"])).not.toContain("Checked-in time");
  });

  it("check-in method ON adds the column, OFF removes it", () => {
    expect(headers(["check_in_method"])).toContain("Check-in method");
    expect(headers(["rating"])).not.toContain("Check-in method");
  });

  it("all three OFF keeps the existing Players page behaviour unchanged", () => {
    expect(headers(["registration_number", "rating", "federation", "club"])).toEqual([
      "Seed",
      "Player",
      "Rating",
      "Fed",
      "Club",
    ]);
  });

  it("all three ON renders them after the existing player columns", () => {
    expect(headers(["registration_number", ...ALL])).toEqual([
      "Seed",
      "Player",
      "Check-in status",
      "Checked-in time",
      "Check-in method",
    ]);
  });

  it("a checked-in player shows status, canonical timestamp and stored method", () => {
    expect(cell(ALL, 0, "Check-in status")).toBe("Checked in");
    const time = cell(ALL, 0, "Checked-in time");
    expect(time).not.toBe("—");
    expect(time).toContain("2026");
    expect(time).toContain(
      new Date("2026-08-09T15:12:00.000Z").toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
    );
    // Canonical stored method ('qr'), rendered with the application label.
    expect(cell(ALL, 0, "Check-in method")).toBe("QR scan");
  });

  it("a player who has not checked in gets the placeholder values", () => {
    expect(cell(ALL, 1, "Check-in status")).toBe("Not checked in");
    expect(cell(ALL, 1, "Checked-in time")).toBe("—");
    expect(cell(ALL, 1, "Check-in method")).toBe("—");
  });

  it("a player with no check-in record at all is 'Not checked in'", () => {
    expect(cell(ALL, 2, "Check-in status")).toBe("Not checked in");
    expect(cell(ALL, 2, "Checked-in time")).toBe("—");
    expect(cell(ALL, 2, "Check-in method")).toBe("—");
  });

  it("tournament A settings do not affect tournament B", () => {
    const a = buildClubReport(snapshotWith(ALL, "tournament-a"));
    const b = buildClubReport(snapshotWith(["rating"], "tournament-b"));
    expect(a.columns.map((c) => c.label)).toContain("Check-in status");
    expect(b.columns.map((c) => c.label)).not.toContain("Check-in status");
    expect(b.columns.map((c) => c.label)).not.toContain("Checked-in time");
    expect(b.columns.map((c) => c.label)).not.toContain("Check-in method");
  });

  it("check-in facts never reach the projection when the columns are disabled", () => {
    const snapshot = snapshotWith(["rating"]);
    const serialized = JSON.stringify(snapshot).toLowerCase();
    expect(serialized).not.toContain("checked_in");
    expect(serialized).not.toContain("check_in_method");
  });

  it("the public projection exposes no private fields when the columns are enabled", () => {
    const snapshot = snapshotWith(ALL);
    const serialized = JSON.stringify(snapshot).toLowerCase();
    for (const leak of [
      "email",
      "phone",
      "payment",
      "registration_id",
      "public_token",
      "answers",
      "checked_in_by",
      "note",
    ]) {
      expect(serialized).not.toContain(leak);
    }
    expect(Object.keys(snapshot.players[0]).sort()).toEqual([
      "check_in_method",
      "checked_in",
      "checked_in_at",
      "club_name",
      "federation",
      "id",
      "is_active",
      "name",
      "rating",
      "registration_number",
      "seed",
    ]);
  });

  it("existing player-display fields keep working alongside check-in columns", () => {
    const table = buildClubReport(
      snapshotWith(["registration_number", "rating", "federation", "club", ...ALL]),
    );
    expect(table.columns.map((c) => c.label)).toEqual([
      "Seed",
      "Player",
      "Rating",
      "Fed",
      "Club",
      "Check-in status",
      "Checked-in time",
      "Check-in method",
    ]);
    expect(reportCellText(table.rows[0][1])).toContain("SO-0001");
  });

  it("does not change other public reports or exports", () => {
    const snapshot = snapshotWith(ALL);
    const standingsCols = snapshot.standings.rows.length;
    expect(standingsCols).toBeGreaterThan(0);
    const record = playerRecords(snapshot)[0] as Record<string, unknown>;
    expect(Object.keys(record)).not.toContain("checked_in");
    expect(Object.keys(record)).not.toContain("check_in_method");
  });
});
