import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const migration = "db/migrations/20261111000000_tournament_player_history_delete_guard.sql";
const rollback = "db/rollbacks/20261111000000_tournament_player_history_delete_guard_down.sql";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let db: PGlite;

async function count(table: string) {
  return (await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0]
    ?.n;
}
async function remove(role = "authenticated") {
  await db.exec(`set role ${role}`);
  try {
    return await db.query("delete from public.tournament_players where id=$1", [id(10)]);
  } finally {
    await db.exec("reset role");
  }
}
async function pairing(side = "white", result: string | null = "1-0", status = "completed") {
  await db.query(
    "insert into public.rounds(id,tournament_id,round_number,status) values($1,$2,1,$3)",
    [id(20), id(1), status],
  );
  await db.query(
    "insert into public.pairings(id,round_id,board_number,white_player_id,black_player_id) values($1,$2,1,$3,$4)",
    [id(30), id(20), side === "white" ? id(3) : id(4), side === "white" ? id(4) : id(3)],
  );
  if (result)
    await db.query(
      "insert into public.results(pairing_id,white_score,result_code) values($1,1,$2)",
      [id(30), result],
    );
}

beforeEach(async () => {
  db = new PGlite();
  // Only auth/org dependencies are stubbed. Game/enrollment/FK definitions below
  // are the actual repository migrations, not simplified substitutes.
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create table public.organizations(id uuid primary key);
    create table public.players(id uuid primary key);
    create function public.is_org_member(uuid,text) returns boolean language sql as $$select true$$;
    create function public.has_role(uuid,text) returns boolean language sql as $$select false$$;
    create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at := now(); return new; end$$;
    grant usage on schema public,auth to authenticated,service_role,anon;
    grant execute on function auth.uid() to authenticated,service_role,anon;`);
  for (const name of [
    "20260729000100_enums.sql",
    "20260729000500_tournaments.sql",
    "20260729000600_rounds_pairings_results.sql",
    "20260729000700_player_round_state_history.sql",
    "20260729001500_events.sql",
    "20260729001600_playoffs.sql",
  ])
    await db.exec(readFileSync(`db/migrations/${name}`, "utf8"));
  await db.exec(`create function public.can_manage_tournament(uuid) returns boolean language sql as $$select true$$;
    drop policy tp_delete on public.tournament_players;
    create policy tp_delete on public.tournament_players for delete to authenticated using(public.can_manage_tournament(tournament_id));`);
  await db.query("insert into auth.users values($1)", [id(2)]);
  await db.query("insert into public.organizations values($1)", [id(5)]);
  await db.query("insert into public.players values($1),($2)", [id(3), id(4)]);
  await db.query(
    "insert into public.tournaments(id,organization_id,owner_id,name,slug,num_rounds) values($1,$2,$3,'Fixture','fixture',5)",
    [id(1), id(5), id(2)],
  );
  await db.query(
    "insert into public.tournament_players(id,tournament_id,player_id) values($1,$2,$3)",
    [id(10), id(1), id(3)],
  );
  // Minimal registration dependencies; execute the actual review/soft-delete
  // and organizer-cleanup function bodies from the repository below.
  await db.exec(`create type public.registration_status as enum('pending','payment_pending','approved','checked_in','rejected','cancelled','withdrawn','waitlisted');
    create table public.registrations(id uuid primary key, organization_id uuid, tournament_id uuid,
      player_id uuid, tournament_player_id uuid references public.tournament_players(id) on delete set null,
      form_id uuid, source text, status public.registration_status, deleted_at timestamptz,
      deleted_by uuid, reviewed_by uuid, reviewed_at timestamptz, review_note text);
    create table public.registration_events(registration_id uuid, organization_id uuid, event_type text,
      from_status public.registration_status, to_status public.registration_status, actor_id uuid, payload jsonb);
    create table public.tournament_participants(id uuid primary key,
      tournament_player_id uuid references public.tournament_players(id) on delete set null);
    create function public.registration_transition_allowed(public.registration_status,public.registration_status) returns boolean language sql as $$select true$$;
    create function public.registration_promote_waitlist(uuid) returns int language sql as $$select 0$$;
    grant select,insert,update,delete on public.registrations,public.registration_events,public.tournament_participants to authenticated,service_role;`);
  const inbox = readFileSync(
    "db/migrations/20260803000400_organizer_registration_inbox.sql",
    "utf8",
  );
  for (const name of ["organizer_review_registration", "organizer_soft_delete_registration"]) {
    const start = inbox.indexOf(`create or replace function public.${name}(`);
    const end = inbox.indexOf("$$;", start);
    if (start < 0 || end < start) throw new Error(`Missing fixture function ${name}`);
    await db.exec(inbox.slice(start, end + 3));
  }
  const participation = readFileSync(
    "db/migrations/20260888000000_manual_tournament_participation.sql",
    "utf8",
  );
  const start = participation.indexOf(
    "create or replace function public.tournament_players_remove_participation()",
  );
  const end = participation.indexOf("$$;", start);
  if (start < 0 || end < start) throw new Error("Missing organizer cleanup fixture function");
  await db.exec(participation.slice(start, end + 3));
  await db.exec(`create trigger trg_tournament_players_remove_participation after delete on public.tournament_players
    for each row execute function public.tournament_players_remove_participation();`);
});
afterEach(async () => {
  await db.close();
});

describe("proposed enrollment deletion history guard", () => {
  it("reproduces the current authenticated bypass: enrollment disappears but completed result remains", async () => {
    await pairing();
    await remove();
    expect(await count("tournament_players")).toBe(0);
    expect(await count("pairings")).toBe(1);
    expect(await count("results")).toBe(1);
  });

  it.each(["authenticated", "service_role"])("allows %s removal without games", async (role) => {
    await db.exec(readFileSync(migration, "utf8"));
    await remove(role);
    expect(await count("tournament_players")).toBe(0);
    expect(await count("players")).toBe(2);
  });

  it.each(["authenticated", "service_role"])(
    "blocks %s deletion of completed games and preserves exact records",
    async (role) => {
      await pairing();
      const before = await db.query("select * from public.results");
      await db.exec(readFileSync(migration, "utf8"));
      await expect(remove(role)).rejects.toMatchObject({ code: "23503" });
      expect(await count("tournament_players")).toBe(1);
      expect(await count("pairings")).toBe(1);
      expect((await db.query("select * from public.results")).rows).toEqual(before.rows);
    },
  );

  it.each(["black", "white"])("protects %s unpublished pairing without a result", async (side) => {
    await pairing(side, null, "paired");
    await db.exec(readFileSync(migration, "utf8"));
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
    expect(await count("pairings")).toBe(1);
  });

  it.each(["unplayed", "forfeit_w", "forfeit_b"])("preserves %s result history", async (code) => {
    await pairing("white", code);
    await db.exec(readFileSync(migration, "utf8"));
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
    expect(
      (await db.query<{ result_code: string }>("select result_code from public.results")).rows[0]
        ?.result_code,
    ).toBe(code);
  });

  it("protects a round bye even when there is no pairing row", async () => {
    await db.query(
      "insert into public.rounds(tournament_id,round_number,bye_player_id) values($1,1,$2)",
      [id(1), id(3)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
  });

  it.each([true, false])("protects player-round state (own player=%s)", async (own) => {
    await db.query(
      "insert into public.player_round_state(tournament_id,player_id,round_number,opponent_id,result) values($1,$2,1,$3,1)",
      [id(1), own ? id(3) : id(4), own ? id(4) : id(3)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
    expect(await count("player_round_state")).toBe(1);
  });

  it("protects a completed playoff match", async () => {
    await db.query(
      "insert into public.playoffs(id,tournament_id,bracket_size,num_rounds) values($1,$2,2,1)",
      [id(40), id(1)],
    );
    await db.query(
      "insert into public.playoff_rounds(id,playoff_id,round_number,label) values($1,$2,1,'Final')",
      [id(41), id(40)],
    );
    await db.query(
      "insert into public.playoff_matches(playoff_round_id,board_number,white_player_id,black_player_id,result,winner_player_id) values($1,1,$2,$3,'white_win',$2)",
      [id(41), id(3), id(4)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
    expect(await count("playoff_matches")).toBe(1);
  });

  it("allows withdrawal and reinstatement updates without changing games", async () => {
    await pairing();
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec("set role authenticated");
    await db.query(
      "update public.tournament_players set is_active=false,withdrawn_round=2 where id=$1",
      [id(10)],
    );
    expect(
      (
        await db.query<{ is_active: boolean; withdrawn_round: number }>(
          "select is_active,withdrawn_round from public.tournament_players",
        )
      ).rows[0],
    ).toEqual({ is_active: false, withdrawn_round: 2 });
    await db.query(
      "update public.tournament_players set is_active=true,withdrawn_round=null where id=$1",
      [id(10)],
    );
    await db.exec("reset role");
    expect(await count("results")).toBe(1);
    expect(
      (
        await db.query<{ is_active: boolean; withdrawn_round: null }>(
          "select is_active,withdrawn_round from public.tournament_players",
        )
      ).rows[0],
    ).toEqual({ is_active: true, withdrawn_round: null });
  });

  it("does not mistake an RLS-hidden parent/history for permission to delete", async () => {
    await pairing();
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec(`drop policy tournaments_select_auth on public.tournaments;
      drop policy tournaments_select_anon on public.tournaments;
      drop policy rounds_select_auth on public.rounds;
      drop policy rounds_select_anon on public.rounds;
      drop policy tp_select_auth on public.tournament_players;
      create policy fixture_tp_read on public.tournament_players for select to authenticated using(true);`);
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
  });

  it("preserves permitted tournament deletion cascades and global players", async () => {
    await pairing();
    await db.exec(readFileSync(migration, "utf8"));
    await db.query("delete from public.tournaments where id=$1", [id(1)]);
    for (const table of ["tournament_players", "rounds", "pairings", "results"])
      expect(await count(table)).toBe(0);
    expect(await count("players")).toBe(2);
  });

  it("permits organization-to-tournament cascades in the isolated fixture", async () => {
    await pairing();
    await db.exec(readFileSync(migration, "utf8"));
    await db.query("delete from public.organizations where id=$1", [id(5)]);
    expect(await count("tournaments")).toBe(0);
    expect(await count("tournament_players")).toBe(0);
    expect(await count("results")).toBe(0);
  });

  it("runs rollback without reshaping records and restores previous deletion behavior", async () => {
    await pairing();
    await db.exec(readFileSync(migration, "utf8"));
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
    await db.exec(readFileSync(rollback, "utf8"));
    expect(await count("tournament_players")).toBe(1);
    await remove();
    expect(await count("tournament_players")).toBe(0);
    expect(await count("results")).toBe(1);
  });

  it("denies unrelated staff deletion under existing RLS even without game history", async () => {
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec(
      "create or replace function public.can_manage_tournament(uuid) returns boolean language sql as $$select false$$",
    );
    await remove();
    expect(await count("tournament_players")).toBe(1);
  });

  it.each(["authenticated", "service_role"])(
    "blocks %s re-pointing an enrollment with history to another player",
    async (role) => {
      await pairing();
      await db.exec(readFileSync(migration, "utf8"));
      await db.exec(`set role ${role}`);
      try {
        await expect(
          db.query("update public.tournament_players set player_id=$1 where id=$2", [
            id(4),
            id(10),
          ]),
        ).rejects.toMatchObject({ code: "23503" });
      } finally {
        await db.exec("reset role");
      }
      expect((await db.query("select player_id from public.tournament_players")).rows).toEqual([
        { player_id: id(3) },
      ]);
    },
  );

  it("blocks moving an enrollment with history to another tournament", async () => {
    await pairing();
    await db.query(
      "insert into public.tournaments(id,organization_id,owner_id,name,slug,num_rounds) values($1,$2,$3,'Other','other',5)",
      [id(60), id(5), id(2)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await expect(
      db.query("update public.tournament_players set tournament_id=$1 where id=$2", [
        id(60),
        id(10),
      ]),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("allows correcting the player of an entry with no history", async () => {
    await db.exec(readFileSync(migration, "utf8"));
    await db.query("update public.tournament_players set player_id=$1 where id=$2", [
      id(4),
      id(10),
    ]);
    expect((await db.query("select player_id from public.tournament_players")).rows).toEqual([
      { player_id: id(4) },
    ]);
  });

  it("allows a no-op identity write alongside withdrawal fields on a historical entry", async () => {
    await pairing();
    await db.exec(readFileSync(migration, "utf8"));
    await db.query(
      "update public.tournament_players set player_id=player_id, is_active=false where id=$1",
      [id(10)],
    );
    expect(await count("tournament_players")).toBe(1);
  });

  async function enrollOpponent(extra = "") {
    await db.query(
      `insert into public.tournament_players(id,tournament_id,player_id${extra ? ",is_active,withdrawn_round" : ""}) values($1,$2,$3${extra})`,
      [id(11), id(1), id(4)],
    );
  }
  async function playoffRound() {
    await db.query(
      "insert into public.playoffs(id,tournament_id,bracket_size,num_rounds) values($1,$2,2,1)",
      [id(40), id(1)],
    );
    await db.query(
      "insert into public.playoff_rounds(id,playoff_id,round_number,label) values($1,$2,1,'Final')",
      [id(41), id(40)],
    );
  }

  it("history writers succeed for enrolled players (pairing, bye, state, playoff seed, match)", async () => {
    await enrollOpponent();
    await db.exec(readFileSync(migration, "utf8"));
    await pairing();
    await db.query(
      "insert into public.rounds(tournament_id,round_number,bye_player_id) values($1,2,$2)",
      [id(1), id(3)],
    );
    await db.query(
      "insert into public.player_round_state(tournament_id,player_id,round_number,opponent_id,result) values($1,$2,1,$3,1)",
      [id(1), id(3), id(4)],
    );
    await playoffRound();
    await db.query(
      "insert into public.playoff_players(playoff_id,player_id,seed) values($1,$2,1)",
      [id(40), id(3)],
    );
    await db.query(
      "insert into public.playoff_matches(playoff_round_id,board_number,white_player_id,black_player_id) values($1,1,$2,$3)",
      [id(41), id(3), id(4)],
    );
    expect(await count("pairings")).toBe(1);
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
  });

  it.each([
    [
      "pairing",
      "insert into public.pairings(round_id,board_number,white_player_id,black_player_id) values($1,1,$2,$3)",
    ],
    ["bye", "insert into public.rounds(tournament_id,round_number,bye_player_id) values($4,2,$3)"],
    [
      "round state",
      "insert into public.player_round_state(tournament_id,player_id,round_number,opponent_id) values($4,$2,1,$3)",
    ],
    [
      "playoff seed",
      "insert into public.playoff_players(playoff_id,player_id,seed) values($5,$3,1)",
    ],
    [
      "playoff match",
      "insert into public.playoff_matches(playoff_round_id,board_number,white_player_id,black_player_id) values($6,1,$2,$3)",
    ],
  ])("refuses a %s that references a player not entered in the tournament", async (_label, sql) => {
    await db.query(
      "insert into public.rounds(id,tournament_id,round_number,status) values($1,$2,1,'paired')",
      [id(20), id(1)],
    );
    await playoffRound();
    await db.exec(readFileSync(migration, "utf8"));
    const params = [id(20), id(3), id(4), id(1), id(40), id(41)];
    const used = [...new Set([...sql.matchAll(/\$(\d)/g)].map((m) => Number(m[1])))].sort();
    const text = used.reduce((s, n, i) => s.replaceAll(`$${n}`, `$${i + 1}`), sql);
    await expect(
      db.query(
        text,
        used.map((n) => params[n - 1]),
      ),
    ).rejects.toMatchObject({
      code: "23503",
      constraint: "tournament_player_enrollment",
    });
  });

  it("refuses pairing a player in a round they have withdrawn from, allows earlier rounds", async () => {
    await enrollOpponent(",false,2");
    await db.query(
      "insert into public.rounds(id,tournament_id,round_number,status) values($1,$2,1,'paired'),($3,$2,2,'paired')",
      [id(20), id(1), id(21)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await db.query(
      "insert into public.pairings(round_id,board_number,white_player_id,black_player_id) values($1,1,$2,$3)",
      [id(20), id(3), id(4)],
    );
    await expect(
      db.query(
        "insert into public.pairings(round_id,board_number,white_player_id,black_player_id) values($1,1,$2,$3)",
        [id(21), id(3), id(4)],
      ),
    ).rejects.toMatchObject({ code: "23503", constraint: "tournament_player_eligibility" });
    await expect(
      db.query("update public.rounds set bye_player_id=$1 where id=$2", [id(4), id(21)]),
    ).rejects.toMatchObject({ constraint: "tournament_player_eligibility" });
  });

  it("reinstated players can be paired again", async () => {
    await enrollOpponent(",false,1");
    await db.query(
      "insert into public.rounds(id,tournament_id,round_number,status) values($1,$2,1,'paired')",
      [id(20), id(1)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await db.query(
      "update public.tournament_players set is_active=true, withdrawn_round=null where id=$1",
      [id(11)],
    );
    await db.query(
      "insert into public.pairings(round_id,board_number,white_player_id,black_player_id) values($1,1,$2,$3)",
      [id(20), id(3), id(4)],
    );
    expect(await count("pairings")).toBe(1);
  });

  it("does not re-validate a pairing update that leaves players unchanged", async () => {
    await pairing();
    await db.exec(readFileSync(migration, "utf8"));
    // id(4) is not enrolled, but an unrelated column update must not be blocked.
    await db.query("update public.pairings set board_number=2 where id=$1", [id(30)]);
    expect(await count("pairings")).toBe(1);
  });

  it("protects a playoff seed as history", async () => {
    await playoffRound();
    await db.query(
      "insert into public.playoff_players(playoff_id,player_id,seed) values($1,$2,1)",
      [id(40), id(3)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await expect(remove()).rejects.toMatchObject({ code: "23503" });
  });

  it("rolls back the entire mixed clean/historical bulk deletion", async () => {
    await pairing();
    await db.query(
      "insert into public.tournament_players(id,tournament_id,player_id) values($1,$2,$3)",
      [id(11), id(1), id(4)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec("set role authenticated");
    await expect(
      db.query("delete from public.tournament_players where tournament_id=$1", [id(1)]),
    ).rejects.toMatchObject({ code: "23503" });
    await db.exec("reset role");
    expect(await count("tournament_players")).toBe(2);
    expect(await count("results")).toBe(1);
  });

  it("does not block clean removal for history in another tournament", async () => {
    await pairing();
    await db.query(
      "insert into public.tournaments(id,organization_id,owner_id,name,slug,num_rounds) values($1,$2,$3,'Other','other',5)",
      [id(6), id(5), id(2)],
    );
    await db.query("update public.rounds set tournament_id=$1 where id=$2", [id(6), id(20)]);
    await db.exec(readFileSync(migration, "utf8"));
    await remove();
    expect(await count("tournament_players")).toBe(0);
    expect(await count("results")).toBe(1);
  });

  it("retains form registrations/participants with null links and removes only organizer entries on clean removal", async () => {
    await db.query(
      "insert into public.registrations(id,tournament_id,player_id,tournament_player_id,source,status,form_id) values($1,$2,$3,$4,'form','approved',$5),($6,$2,$3,$4,'organizer','approved',null)",
      [id(50), id(1), id(3), id(10), id(52), id(51)],
    );
    await db.query("insert into public.tournament_participants values($1,$2)", [id(53), id(10)]);
    await db.exec(readFileSync(migration, "utf8"));
    await remove();
    expect(
      (await db.query("select id,tournament_player_id from public.registrations")).rows,
    ).toEqual([{ id: id(50), tournament_player_id: null }]);
    expect(
      (await db.query("select tournament_player_id from public.tournament_participants")).rows,
    ).toEqual([{ tournament_player_id: null }]);
  });

  it.each(["withdrawn", "cancelled", "rejected", "waitlisted"])(
    "registration review to %s withdraws (not deletes) an entry with history and audits it",
    async (toStatus) => {
      await pairing();
      await db.query(
        "insert into public.registrations(id,organization_id,tournament_id,player_id,tournament_player_id,source,status) values($1,$2,$3,$4,$5,'form','approved')",
        [id(50), id(5), id(1), id(3), id(10)],
      );
      await db.exec(readFileSync(migration, "utf8"));
      await db.exec("set role authenticated");
      await db.query("select public.organizer_review_registration($1,$2,'reason',false)", [
        id(50),
        toStatus,
      ]);
      await db.exec("reset role");
      expect(
        (await db.query("select status,tournament_player_id from public.registrations")).rows,
      ).toEqual([{ status: toStatus, tournament_player_id: id(10) }]);
      // Round 1 is completed with a recorded result, so the player leaves from round 2.
      expect(
        (await db.query("select is_active,withdrawn_round from public.tournament_players")).rows,
      ).toEqual([{ is_active: false, withdrawn_round: 2 }]);
      expect(
        (
          await db.query<{ event_type: string; payload: unknown }>(
            "select event_type,payload from public.registration_events order by event_type",
          )
        ).rows.map((r) => r.event_type),
      ).toEqual(["enrollment_released", toStatus].sort());
      expect(await count("results")).toBe(1);
    },
  );

  it("registration soft delete withdraws an entry with history, keeps the link and audits it", async () => {
    await pairing();
    await db.query(
      "insert into public.registrations(id,organization_id,tournament_id,player_id,tournament_player_id,source,status) values($1,$2,$3,$4,$5,'form','approved')",
      [id(50), id(5), id(1), id(3), id(10)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec("set role authenticated");
    await db.query("select public.organizer_soft_delete_registration($1)", [id(50)]);
    await db.exec("reset role");
    const reg = (
      await db.query<{ deleted_at: string | null; tournament_player_id: string }>(
        "select deleted_at,tournament_player_id from public.registrations",
      )
    ).rows[0];
    expect(reg?.deleted_at).not.toBeNull();
    expect(reg?.tournament_player_id).toBe(id(10));
    expect((await db.query("select is_active from public.tournament_players")).rows).toEqual([
      { is_active: false },
    ]);
    expect((await db.query("select payload from public.registration_events")).rows).toEqual([
      { payload: { enrollment: "withdrawn" } },
    ]);
  });

  it.each(["review", "soft_delete"])(
    "registration %s still deletes a clean entry and clears the link",
    async (operation) => {
      await db.query(
        "insert into public.registrations(id,organization_id,tournament_id,player_id,tournament_player_id,source,status) values($1,$2,$3,$4,$5,'form','approved')",
        [id(50), id(5), id(1), id(3), id(10)],
      );
      await db.exec(readFileSync(migration, "utf8"));
      await db.exec("set role authenticated");
      await db.query(
        operation === "review"
          ? "select public.organizer_review_registration($1,'withdrawn',null,false)"
          : "select public.organizer_soft_delete_registration($1)",
        [id(50)],
      );
      await db.exec("reset role");
      expect(await count("tournament_players")).toBe(0);
      expect(
        (await db.query("select tournament_player_id from public.registrations")).rows,
      ).toEqual([{ tournament_player_id: null }]);
    },
  );

  it("registration exit withdraws from the open round when the player has an undecided board", async () => {
    await pairing("white", null, "paired");
    await db.query(
      "insert into public.registrations(id,organization_id,tournament_id,player_id,tournament_player_id,source,status) values($1,$2,$3,$4,$5,'form','approved')",
      [id(50), id(5), id(1), id(3), id(10)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await db.query("select public.organizer_review_registration($1,'withdrawn',null,false)", [
      id(50),
    ]);
    expect(
      (await db.query("select is_active,withdrawn_round from public.tournament_players")).rows,
    ).toEqual([{ is_active: false, withdrawn_round: 1 }]);
    expect(await count("pairings")).toBe(1);
  });

  it("rollback restores the original registration bodies (clean delete path works again)", async () => {
    await pairing();
    await db.query(
      "insert into public.registrations(id,organization_id,tournament_id,player_id,tournament_player_id,source,status) values($1,$2,$3,$4,$5,'form','approved')",
      [id(50), id(5), id(1), id(3), id(10)],
    );
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec(readFileSync(rollback, "utf8"));
    await db.query("select public.organizer_soft_delete_registration($1)", [id(50)]);
    expect(await count("tournament_players")).toBe(0);
    expect(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from pg_proc where proname in ('release_tournament_enrollment','tournament_player_has_history')",
        )
      ).rows[0]?.n,
    ).toBe(0);
  });

  it("direct event deletion keeps its tournament and game history, while explicit section deletion still cascades", async () => {
    await pairing();
    await db.query(
      "insert into public.events(id,organization_id,name,slug) values($1,$2,'Event','event')",
      [id(60), id(5)],
    );
    await db.query("update public.tournaments set event_id=$1 where id=$2", [id(60), id(1)]);
    await db.exec(readFileSync(migration, "utf8"));
    await db.query("delete from public.events where id=$1", [id(60)]);
    expect(await count("tournament_players")).toBe(1);
    expect(await count("results")).toBe(1);
    expect((await db.query("select event_id from public.tournaments")).rows).toEqual([
      { event_id: null },
    ]);
    await db.query("delete from public.tournaments where id=$1", [id(1)]);
    expect(await count("tournament_players")).toBe(0);
    expect(await count("results")).toBe(0);
  });
});
