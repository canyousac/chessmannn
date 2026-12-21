import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  filterClubCandidates,
  selectableCandidates,
  type ClubCandidate,
} from "@/services/club/club-enrollment";
import { planEnrollment } from "@/services/club/enrollment-sources";

const menu = readFileSync("src/components/tournaments/AddPlayerMenu.tsx", "utf8");
const dialog = readFileSync("src/components/tournaments/AddFromClubDialog.tsx", "utf8");
const route =
  readFileSync("src/routes/_authenticated/tournaments.$slug.tsx", "utf8") +
  readFileSync("src/components/workspace/TournamentDashboard.tsx", "utf8");
const service = readFileSync("src/services/club/enrollmentSources.functions.ts", "utf8");

const candidate = (over: Partial<ClubCandidate> & { id: string; name: string }): ClubCandidate => ({
  rating: 1000,
  federation: null,
  phone: null,
  external_id: null,
  ...over,
});

const members: ClubCandidate[] = [
  candidate({ id: "p1", name: "Siva Pullaiah Mangali", rating: 1200, federation: "IND" }),
  candidate({ id: "p2", name: "Player B", rating: 1150, phone: "9876543210" }),
  candidate({ id: "p3", name: "Player C", rating: 1080, external_id: "FIDE-42" }),
];

describe("add players from club", () => {
  it("offers Add from club alongside the existing menu entries", () => {
    expect(menu).toContain("Add player</DropdownMenuItem>");
    expect(menu).toContain("Add from club</DropdownMenuItem>");
    expect(menu).toContain("Import players</DropdownMenuItem>");
    expect(route).toContain("onAddFromClub={() => setOpenFromClub(true)}");
    // Existing flows are untouched.
    expect(route).toContain("onAddPlayer={() => setOpenAddPlayer(true)}");
    expect(route).toContain("<ImportPlayersDialog");
  });

  it("loads only the organization's clubs and their members", () => {
    expect(dialog).toContain("listClubs");
    expect(dialog).toContain("listClubEnrollmentCandidates");
    expect(service).toContain('.eq("organization_id", org.id)');
    expect(service).toContain("You don't have access to this club.");
    expect(service).toContain('.eq("players.organization_id", org.id)');
  });

  it("never writes club membership or player profiles", () => {
    expect(dialog).not.toMatch(/addPlayersToList|removePlayersFromList|updatePlayer/);
    const candidates = service.slice(service.indexOf("listClubEnrollmentCandidates"));
    expect(candidates).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
  });

  it("searches name, federation, phone, player id and registration number", () => {
    expect(filterClubCandidates(members, "siva").map((p) => p.id)).toEqual(["p1"]);
    expect(filterClubCandidates(members, "IND").map((p) => p.id)).toEqual(["p1"]);
    expect(filterClubCandidates(members, "98765").map((p) => p.id)).toEqual(["p2"]);
    expect(filterClubCandidates(members, "fide-42").map((p) => p.id)).toEqual(["p3"]);
    expect(filterClubCandidates(members, "R-7", new Map([["p2", "R-7"]])).map((p) => p.id)).toEqual(
      ["p2"],
    );
    expect(filterClubCandidates(members, "  ").map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("detects already enrolled players and never duplicates them", () => {
    const enrolled = new Set(["p1"]);
    expect(selectableCandidates(members, enrolled).map((p) => p.id)).toEqual(["p2", "p3"]);
    const plan = planEnrollment(["p1", "p2", "p2", "p3"], enrolled);
    expect(plan.toEnroll).toEqual(["p2", "p3"]);
    expect(plan.alreadyEnrolled).toEqual(["p1"]);
  });

  it("marks already enrolled rows and disables their checkbox", () => {
    expect(dialog).toContain("Already added");
    expect(dialog).toContain("disabled={already}");
  });

  it("enrolls in one bulk call through the existing enrollment function", () => {
    expect(route).toContain("const enrollFromClubMut");
    expect(route).toContain("enroll({ data: { tournament_id: tournament!.id, player_ids } })");
    // Roster and counts refresh from the same invalidation helpers.
    expect(route).toMatch(/enrollFromClubMut[\s\S]{0,400}invalidateE\(\)/);
    expect(route).toMatch(/enrollFromClubMut[\s\S]{0,400}invalidateT\(\)/);
  });

  it("handles the empty states", () => {
    expect(dialog).toContain("No clubs yet");
    expect(dialog).toContain("Create a Club to reuse groups of players across tournaments.");
    expect(dialog).toContain("Go to Clubs");
    expect(dialog).toContain("No players in this club yet.");
  });

  it("stays inside the mobile viewport", () => {
    expect(dialog).toContain("ResponsiveDialog");
    expect(dialog).toContain("calc(100vw-2rem)");
  });
});
