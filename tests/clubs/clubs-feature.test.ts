import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ORGANIZATION_NAV } from "@/components/layout/WorkspaceSidebar";
import { clubInputSchema, searchPlayersPageSchema } from "@/services/club/clubs.schema";
import { planEnrollment } from "@/services/club/enrollment-sources";

const migration = readFileSync("db/migrations/20260874000000_clubs_as_player_groups.sql", "utf8");
const authorizationFix = readFileSync(
  "db/migrations/20260875000000_fix_club_members_authorization.sql",
  "utf8",
);
const membershipService = readFileSync("src/services/club/clubGroups.functions.ts", "utf8");

describe("clubs as reusable player groups", () => {
  it("is reachable from the organization navigation", () => {
    expect(ORGANIZATION_NAV.some((item) => item.to === "/clubs" && item.label === "Clubs")).toBe(
      true,
    );
  });

  it("accepts name, optional description and optional logo", () => {
    expect(clubInputSchema.parse({ name: "  Sunday Chess Club  " })).toEqual({
      name: "Sunday Chess Club",
      description: undefined,
      logo_url: undefined,
    });
    expect(
      clubInputSchema.parse({ name: "A", description: "  ", logo_url: "https://x.test/l.png" }),
    ).toEqual({ name: "A", description: null, logo_url: "https://x.test/l.png" });
    expect(() => clubInputSchema.parse({ name: "" })).toThrow();
  });

  it("keeps the club source separate from the club affiliation filter", () => {
    const parsed = searchPlayersPageSchema.parse({
      sourceClubId: "11111111-1111-4111-8111-111111111111",
      clubId: "22222222-2222-4222-8222-222222222222",
    });
    expect(parsed.sourceClubId).not.toBe(parsed.clubId);
    expect(parsed.limit).toBe(50);
  });

  it("re-enrolling the same club members never duplicates a roster entry", () => {
    const members = ["a", "b", "c"];
    const first = planEnrollment(members, new Set());
    expect(first.toEnroll).toEqual(members);
    const second = planEnrollment(members, new Set(members));
    expect(second.toEnroll).toEqual([]);
    expect(second.alreadyEnrolled).toEqual(members);
  });

  it("stores membership as a club/player relationship with RLS and grants", () => {
    expect(migration).toContain("create table if not exists public.club_members");
    expect(migration).toContain("primary key (club_id, player_id)");
    expect(migration).toContain("grant select, insert, update, delete on public.club_members");
    expect(migration).toContain("alter table public.club_members enable row level security");
    expect(migration).toContain('create policy "club_members_select"');
  });

  it("seeds membership from the existing player club affiliation", () => {
    expect(migration).toContain("insert into public.club_members (club_id, player_id)");
    expect(migration).toContain("where p.club_id is not null");
    expect(migration).toContain("trg_players_club_membership");
  });

  it("does not touch tournament rosters", () => {
    expect(migration).not.toMatch(/tournament_players/);
  });

  it("authorizes membership inserts against the new relationship columns", () => {
    expect(authorizationFix).toContain("p.id = club_members.player_id");
    expect(authorizationFix).toContain("c.id = club_members.club_id");
    expect(authorizationFix).toContain("p.organization_id = c.organization_id");
    expect(authorizationFix).not.toMatch(/where c\.id = club_id\b/);
  });

  it("preserves organization isolation in the affiliation sync trigger", () => {
    expect(authorizationFix).toContain("c.organization_id = new.organization_id");
    expect(authorizationFix).toContain("Player and club must belong to the same organization");
  });

  it("uses the established current-organization guard before membership writes", () => {
    expect(membershipService).toContain("await authorizeClubMembershipWrite");
    expect(membershipService).toContain('.eq("organization_id", org.id)');
    expect(membershipService).toContain("playerIds");
  });

  it("keeps genuine permission failures distinct from other database failures", () => {
    expect(membershipService).toContain('error.code === "42501"');
    expect(membershipService).toContain("throw new Error(error.message)");
  });
});
