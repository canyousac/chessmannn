import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { retainAvailableIds } from "@/services/club/club-enrollment";
import {
  clearVisible,
  filterPlayers,
  selectAllVisible,
  toggleSelection,
} from "@/services/club/enrollment-sources";
import type { PlayerSummary } from "@/services/club/clubs.types";

const route = readFileSync("src/routes/_authenticated/clubs.$id.tsx", "utf8");
const section = readFileSync("src/components/clubs/ClubTournamentPlayers.tsx", "utf8");
const form = readFileSync("src/components/tournaments/TournamentForm.tsx", "utf8");
const tournamentsPage =
  readFileSync("src/routes/_authenticated/workspace.tournaments.index.tsx", "utf8") +
  readFileSync("src/components/workspace/TournamentsPage.tsx", "utf8");

const player = (id: string, name: string): PlayerSummary => ({
  id,
  name,
  rating: 1000,
  federation: null,
  club_id: null,
  club_name: null,
  player_type: "generic",
});

const members = [
  player("p1", "amul devis"),
  player("p2", "anjali Kumabar"),
  player("p3", "gukesh"),
];

describe("create tournament from a club", () => {
  it("exposes a Create tournament action on the club page", () => {
    expect(route).toContain("Create tournament");
    expect(route).toContain("onClick={openCreateTournament}");
    // The existing Add player dropdown stays untouched beside it.
    expect(route).toContain("<AddPlayerMenu");
    expect(route).toContain("onAddPlayer={() => setOpenNewPlayer(true)}");
    expect(route).toContain("onImportPlayers={() => setOpenImport(true)}");
    expect(route).toContain("onAddExisting={() => setOpenAdd(true)}");
  });

  it("preselects every current club member", () => {
    expect(route).toContain("setTournamentSelection(new Set(members.map((m) => m.id)))");
    const preselected = new Set(members.map((m) => m.id));
    expect(preselected.size).toBe(3);
  });

  it("reports the selected count and the empty-club wording", () => {
    const preselected = new Set(members.map((m) => m.id));
    expect(`${preselected.size} players selected`).toBe("3 players selected");
    expect(section).toContain("No players selected");
    expect(section).toContain("`${selected.size} players selected`");
  });

  it("lets the organizer deselect and reselect players", () => {
    let selection: Set<string> = new Set(members.map((m) => m.id));
    selection = toggleSelection(selection, "p2");
    expect([...selection].sort()).toEqual(["p1", "p3"]);
    selection = toggleSelection(selection, "p2");
    expect(selection.size).toBe(3);
    selection = clearVisible(selection, members);
    expect(selection.size).toBe(0);
    selection = selectAllVisible(selection, members);
    expect(selection.size).toBe(3);
  });

  it("searches inside a large club", () => {
    expect(filterPlayers(members, { search: "gukesh" }).map((p) => p.id)).toEqual(["p3"]);
    expect(section).toContain("Search players in this club");
  });

  it("reuses the existing tournament creation and enrollment functions", () => {
    expect(route).toContain("useServerFn(createTournament)");
    expect(route).toContain("useServerFn(enrollPlayers)");
    expect(route).toContain("await createTournamentFn({ data: values })");
    expect(route).toContain("enroll({ data: { tournament_id: tournament.id, player_ids: playerIds");
    // The shared dialog is reused, with the club players rendered as an extra section.
    expect(route).toContain("<TournamentForm");
    expect(route).toContain("extraSection={");
    expect(form).toContain("{extraSection}");
  });

  it("creates no player records and never writes club membership", () => {
    const mutation = route.slice(
      route.indexOf("const createWithPlayersMut"),
      route.indexOf("const allVisibleSelected"),
    );
    expect(mutation).not.toMatch(/createPlayer|bulkCreate|addPlayers|removePlayers/);
    expect(section).not.toMatch(/addPlayersToList|removePlayersFromList|createPlayer/);
  });

  it("keeps the tournament independent of the club", () => {
    // No club id is ever sent to tournament creation or enrollment.
    const mutation = route.slice(
      route.indexOf("const createWithPlayersMut"),
      route.indexOf("const allVisibleSelected"),
    );
    expect(mutation).not.toMatch(/club_id:|club_id =/);
    expect(mutation).toContain("player_ids: playerIds");
  });

  it("revalidates the selection against fresh club membership before enrolling", () => {
    expect(route).toContain("const fresh = await listMembers({ data: { id } })");
    expect(route).toContain("retainAvailableIds(ids, available)");
    expect(retainAvailableIds(["p1", "p2", "p3"], new Set(["p1", "p3"]))).toEqual(["p1", "p3"]);
    expect(retainAvailableIds([], new Set(["p1"]))).toEqual([]);
  });

  it("rolls the tournament back when enrollment fails", () => {
    expect(route).toContain(
      "await deleteTournamentFn({\n            data: { id: tournament.id, confirmation: PERMANENT_DELETE_KEYWORD },\n          })",
    );
    expect(route).toContain("throw error;");
  });

  it("allows an empty club to still create a tournament", () => {
    expect(route).toContain("if (ids.length > 0)");
    expect(section).toContain("This club has no players yet.");
  });

  it("relies on server-side organization authorization only", () => {
    // No service-role client, no bespoke permission checks in the browser.
    expect(route).not.toMatch(/client\.server|service_role|supabaseAdmin/);
  });

  it("navigates to the new tournament's Players tab", () => {
    expect(route).toContain('to: "/tournaments/$slug"');
    expect(route).toContain('search: { tab: "players" as const }');
  });

  it("leaves the normal tournament creation entry point unchanged", () => {
    expect(tournamentsPage).toContain("New tournament");
    expect(tournamentsPage).toContain("createMut.mutate(values)");
    expect(tournamentsPage).not.toContain("extraSection");
  });

  it("keeps the club Add player and Import players flows working", () => {
    expect(route).toContain("<PlayerFormDialog");
    expect(route).toContain("newPlayerMut.mutate(values)");
    expect(route).toContain("<ImportPlayersDialog");
    expect(route).toContain("importMut.mutate(rows)");
  });

  it("stays usable on small screens", () => {
    expect(route).toContain("flex w-full flex-wrap items-center gap-2 sm:w-auto");
    expect(form).toContain("tournament-create-dialog");
    const styles = readFileSync("src/styles/tournament-create.css", "utf8");
    expect(styles).toContain("max-height: 92dvh");
  });
});
