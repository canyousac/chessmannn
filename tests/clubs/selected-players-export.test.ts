// The ⋯ menu on a bulk player selection ends with "Export players", split from
// the club actions by a divider line. Each list supplies its own writer, so an
// export always carries the columns that list actually shows.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { exportEventPoolCsv, type EventPoolPlayer } from "@/lib/events/event-player-pool";

const menu = readFileSync("src/components/clubs/SelectedPlayersClubMenu.tsx", "utf8");
const allPlayers = readFileSync("src/components/events/EventAllPlayersPanel.tsx", "utf8");
const tournament = readFileSync("src/components/tournaments/TournamentPlayersPanel.tsx", "utf8");

const poolRow = (over: Partial<EventPoolPlayer> = {}): EventPoolPlayer => ({
  key: "p1",
  player_id: "p1",
  registration_id: null,
  name: "Mahesh Naik",
  rating: 1850,
  federation: "IND",
  external_id: "A6-0001",
  avatar_slug: null,
  registration_number: "12",
  registration_status: "approved",
  assignments: [{ tournament_id: "t1", enrollment_id: "e1" }],
  ...over,
});

describe("bulk player export", () => {
  it("puts Export players last, below a divider line", () => {
    const club = menu.indexOf("Create club with selected");
    const divider = menu.indexOf("<DropdownMenuSeparator />", club);
    const exportItem = menu.indexOf("Export players");
    expect(club).toBeGreaterThan(-1);
    expect(divider).toBeGreaterThan(club);
    expect(exportItem).toBeGreaterThan(divider);
    // Check-in has its own optional separator; export keeps the club divider.
    expect(menu.slice(club, exportItem)).toContain("<DropdownMenuSeparator />");
  });

  it("only offers export when the list can write a file", () => {
    expect(menu).toContain("disabled={!onExport}");
    expect(menu).toContain("onSelect={() => onExport?.()}");
  });

  it("writes the columns the All players screen shows", () => {
    const csv = exportEventPoolCsv(
      [
        poolRow({ name: 'Naik, "Mahesh"' }),
        poolRow({
          key: "p2",
          player_id: "p2",
          name: "Anand",
          rating: null,
          federation: null,
          external_id: null,
          registration_number: null,
          registration_status: null,
          assignments: [],
        }),
      ],
      (id) => (id === "t1" ? "age 6" : "Tournament"),
    );
    expect(csv).toBe(
      "name,rating,federation,external_id,registration_number,status,tournaments\r\n" +
        '"Naik, ""Mahesh""",1850,IND,A6-0001,12,approved,age 6\r\n' +
        "Anand,,,,,,",
    );
  });

  it("exports exactly the selected event pool rows", () => {
    expect(allPlayers).toContain("onExport={exportSelected}");
    expect(allPlayers).toContain('usePlayerDetailsExport("event", eventId');
    expect(allPlayers).toContain("pool.filter((p) => selected.has(p.key))");
  });

  it("uses the collected-details export for a tournament roster", () => {
    expect(tournament).toContain("onExport={exportSelected}");
    expect(tournament).toContain('usePlayerDetailsExport("tournament", tournamentId');
    expect(tournament).toContain("enrollments.filter((e) => clubSelected.has(e.player.id))");
  });
});
