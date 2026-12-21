/**
 * Phase 5 — cross-academy participant access model.
 *
 * These tests pin the security shape of the participant link: it widens
 * tournament READ only, it can never be written from a browser, it is scoped
 * to one tournament and the caller's own rows, and organizer / staff / orbiter
 * / public / offline behaviour is untouched.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  PARTICIPANT_HIDDEN_FIELDS,
  narrowTournamentForParticipant,
} from "@/lib/tournaments/participant-view";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const stripSqlComments = (sql: string) =>
  sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

const migration = stripSqlComments(
  read("db/migrations/20260881000000_tournament_participants.sql"),
);
const accessWrites = read("src/services/online/participantAccess.server.ts");
const accessFns = read("src/services/online/participantAccess.functions.ts");
const tournamentFns = read("src/services/tournament/tournaments.functions.ts");
const baseTournaments = stripSqlComments(read("db/migrations/20260729000500_tournaments.sql"));

describe("participant link table", () => {
  it("is one row per tournament and player", () => {
    expect(migration).toContain("create table if not exists public.tournament_participants");
    expect(migration).toContain("unique (tournament_id, profile_id)");
  });

  it("reuses the existing auth profile rather than a new identity", () => {
    expect(migration).toContain("profile_id uuid not null references auth.users(id)");
  });

  it("records how access was granted and allows revocation", () => {
    expect(migration).toContain("source text not null");
    expect(migration).toMatch(/check \(source in \('registration', 'invite'\)\)/);
    expect(migration).toMatch(/check \(status in \('active', 'revoked'\)\)/);
  });

  it("does not duplicate the Lichess participation cache", () => {
    expect(migration).not.toContain("external_tournament_id");
    expect(migration).not.toContain("online_tournament_participants");
  });
});

describe("a browser cannot grant itself access", () => {
  it("grants only select to authenticated, writes to service_role", () => {
    expect(migration).toContain("grant select on public.tournament_participants to authenticated");
    expect(migration).toContain("grant all on public.tournament_participants to service_role");
    expect(migration).not.toMatch(
      /grant[^;]*insert[^;]*tournament_participants[^;]*authenticated/i,
    );
  });

  it("has no insert/update/delete policy at all", () => {
    expect(migration).not.toMatch(
      /on public\.tournament_participants\s+for (insert|update|delete)/,
    );
  });

  it("writes them only through the service role module", () => {
    expect(accessWrites).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(accessWrites).toContain('from("tournament_participants")');
    expect(accessFns).not.toMatch(
      /supabase\s*\n?\s*\.from\("tournament_participants"\)\s*\n?\s*\.(insert|upsert|update|delete)/,
    );
  });

  it("only an authorized organizer may grant or revoke", () => {
    expect(accessFns).toContain(
      'authorizeTournamentOperation(context, data.tournamentId, "players.enroll")',
    );
    expect(accessFns).toContain(
      'authorizeTournamentOperation(context, data.tournamentId, "players.unenroll")',
    );
  });
});

describe("participant A can read exactly the tournament they were linked to", () => {
  it("the helper only matches an active link for the caller", () => {
    expect(migration).toContain("create or replace function public.is_tournament_participant");
    expect(migration).toContain("tp.profile_id = auth.uid()");
    expect(migration).toContain("tp.status = 'active'");
    expect(migration).toContain("tp.tournament_id = _tournament_id");
  });

  it("tournament read is widened by that helper", () => {
    expect(migration).toContain("or public.is_tournament_participant(id)");
    expect(migration).toContain("or public.is_tournament_participant(t.id)");
  });

  it("knowing a tournament id alone grants nothing", () => {
    // The only branch a non-member gains requires a stored row; there is no
    // id-only or "any online tournament" branch anywhere in the migration.
    expect(migration).not.toMatch(/or\s+true/);
    expect(migration).not.toMatch(/using \(true\)/);
  });
});

describe("participant A cannot manage anything", () => {
  it("can_write_tournament is not touched", () => {
    expect(migration).not.toContain("create or replace function public.can_write_tournament");
    expect(baseTournaments).toContain("create or replace function public.can_write_tournament");
  });

  it("no write policy, org-membership helper or orbiter rule is redefined", () => {
    expect(migration).not.toContain("create or replace function public.is_org_member");
    expect(migration).not.toContain("orbiter_tournament_access");
    expect(migration).not.toMatch(/for (insert|update|delete) to authenticated/);
  });

  it("does not widen any tournament operation permission", () => {
    expect(migration).not.toContain("can_write_tournament_area");
  });
});

describe("participant B cannot see participant A's rows", () => {
  it("the link table is own-row for players, staff-only otherwise", () => {
    expect(migration).toContain("using (profile_id = auth.uid())");
    expect(migration).toContain("using (public.can_write_tournament(tournament_id))");
  });

  it("the player list reads only the caller's own links", () => {
    expect(accessFns).toContain('.eq("profile_id", context.userId)');
    expect(accessFns).toContain('.eq("status", "active")');
  });
});

describe("unrelated academy data stays private", () => {
  it("only the tournament read path is widened", () => {
    for (const table of [
      "players",
      "registrations",
      "payments",
      "profiles",
      "organization_members",
    ]) {
      expect(migration).not.toContain(`on public.${table}`);
    }
  });

  it("participants get the player projection, not the organizer one", () => {
    expect(tournamentFns).toContain("narrowTournamentForParticipant");
    expect(tournamentFns).toContain('rpc("can_write_tournament"');
    const narrowed = narrowTournamentForParticipant({
      registration_code: "U12",
      player_fields: ["rating"],
      venue_address: "Secret street 1",
      venue_maps_url: "https://maps.example/x",
    });
    for (const field of PARTICIPANT_HIDDEN_FIELDS) {
      expect(narrowed[field]).toBeNull();
    }
  });
});

describe("existing behaviour is unchanged", () => {
  it("public tournaments keep their own branch", () => {
    expect(migration).toContain("or is_public");
    expect(migration).toContain("t.is_public");
  });

  it("organizer, admin and orbiter branches survive the rewrite", () => {
    expect(migration).toContain("public.is_org_member(organization_id, 'member')");
    expect(migration).toContain("public.has_role(auth.uid(), 'admin')");
    expect(migration).toContain("public.orbiter_has_tournament_access(t.id)");
  });

  it("offline tournaments are not special-cased anywhere", () => {
    expect(migration).not.toContain("mode");
    expect(migration).not.toContain("'offline'");
  });

  it("is reversible", () => {
    expect(migration.length).toBeGreaterThan(0);
    const raw = read("db/migrations/20260881000000_tournament_participants.sql");
    expect(raw).toContain("-- Down:");
    expect(raw).toContain("-- drop table if exists public.tournament_participants;");
  });
});
