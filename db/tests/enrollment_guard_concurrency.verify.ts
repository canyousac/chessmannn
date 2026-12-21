// Manual multi-connection check for the proposed tournament enrollment history
// guard (db/migrations/20261111000000_tournament_player_history_delete_guard.sql).
// Starts a DISPOSABLE local PostgreSQL cluster in a temp folder (never a hosted
// database), loads the real repository migrations with auth/org stubs, and
// races every history write path against enrollment removal in BOTH lock
// orders on two genuine connections. Ordering is deterministic: the first
// transaction is left open, the second is proven to be waiting on a lock
// (pg_stat_activity wait_event_type = 'Lock'), then the first commits.
// Not part of the app build or vitest suite.
//   Requires initdb/pg_ctl on PATH. Run from the repo root:
//   bun ./db/tests/enrollment_guard_concurrency.verify.ts
//   As root, PostgreSQL runs as PG_TEST_USER (an existing unprivileged OS
//   account, default "postgres").
/* eslint-disable */
import { SQL } from "bun";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "enrollment-guard-"));
const data = join(dir, "data");
const port = 54000 + Math.floor(Math.random() * 900);
const pgUser = process.env.PG_TEST_USER ?? "postgres";
const asRoot = process.getuid?.() === 0;
if (asRoot) execFileSync("chown", [pgUser, dir]);
const run = (cmd: string, args: string[]) =>
  execFileSync(
    asRoot ? "setpriv" : cmd,
    asRoot ? ["--reuid", pgUser, "--regid", pgUser, "--clear-groups", cmd, ...args] : args,
    {
      stdio: "pipe",
      env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PG"))),
    },
  );

run("initdb", ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8"]);
run("pg_ctl", [
  "-D", data,
  "-o", `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1`,
  "-l", join(dir, "server.log"),
  "-w", "start",
]);

const url = (db: string) => `postgres://postgres@127.0.0.1:${port}/${db}?sslmode=disable`;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const migration = readFileSync(
  "db/migrations/20261111000000_tournament_player_history_delete_guard.sql",
  "utf8",
);
let failures = 0;
let total = 0;
const check = (name: string, ok: boolean, detail = "") => {
  total++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail && !ok ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};
const errOf = (p: Promise<unknown>) => p.then(() => null, (e: any) => e);
const constraintOf = (e: any) =>
  e?.constraint ?? (String(e?.message ?? "").includes("no longer entered") ? "tournament_player_enrollment"
    : String(e?.message ?? "").includes("has withdrawn") ? "tournament_player_eligibility"
    : String(e?.message ?? "").includes("history") ? "tournament_player_history" : undefined);

let dbCounter = 0;
const admin = new SQL(url("postgres"), { max: 1 });

async function freshDb(opts: { guard?: boolean; dropLocks?: boolean } = {}) {
  const name = `s${++dbCounter}`;
  await admin.unsafe(`create database ${name}`);
  const db = new SQL(url(name), { max: 1 });
  await db.unsafe(`do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
    end $$;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create table public.organizations(id uuid primary key);
    create table public.players(id uuid primary key);
    create function public.is_org_member(uuid,text) returns boolean language sql as $$select true$$;
    create function public.has_role(uuid,text) returns boolean language sql as $$select false$$;
    create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at := now(); return new; end$$;`);
  for (const f of [
    "20260729000100_enums.sql",
    "20260729000500_tournaments.sql",
    "20260729000600_rounds_pairings_results.sql",
    "20260729000700_player_round_state_history.sql",
    "20260729001500_events.sql",
    "20260729001600_playoffs.sql",
  ])
    await db.unsafe(readFileSync(`db/migrations/${f}`, "utf8"));
  // Registration dependencies so the real migration (which redefines the
  // registration RPCs) loads unchanged.
  await db.unsafe(`create type public.registration_status as enum('pending','payment_pending','approved','checked_in','rejected','cancelled','withdrawn','waitlisted')`);
  await db.unsafe(`create table public.registrations(id uuid primary key, organization_id uuid, tournament_id uuid, player_id uuid,
      tournament_player_id uuid references public.tournament_players(id) on delete set null, form_id uuid, source text,
      status public.registration_status, deleted_at timestamptz, deleted_by uuid, reviewed_by uuid, reviewed_at timestamptz, review_note text);
    create table public.registration_events(registration_id uuid, organization_id uuid, event_type text,
      from_status public.registration_status, to_status public.registration_status, actor_id uuid, payload jsonb);
    create function public.registration_transition_allowed(public.registration_status,public.registration_status) returns boolean language sql as $$select true$$;
    create function public.registration_promote_waitlist(uuid) returns int language sql as $$select 0$$;
    create function public.registration_apply_approval(uuid,text,text) returns void language sql as $$select$$;`);
  await db.unsafe(`insert into auth.users values('${id(2)}');
    insert into public.organizations values('${id(5)}');
    insert into public.players values('${id(3)}'),('${id(4)}'),('${id(7)}');
    insert into public.tournaments(id,organization_id,owner_id,name,slug,num_rounds)
      values('${id(1)}','${id(5)}','${id(2)}','Fixture','fixture',5);
    insert into public.tournament_players(id,tournament_id,player_id) values
      ('${id(10)}','${id(1)}','${id(3)}'),('${id(11)}','${id(1)}','${id(4)}');
    insert into public.rounds(id,tournament_id,round_number,status) values('${id(20)}','${id(1)}',1,'paired');
    insert into public.playoffs(id,tournament_id,bracket_size,num_rounds) values('${id(40)}','${id(1)}',2,1);
    insert into public.playoff_rounds(id,playoff_id,round_number,label) values('${id(41)}','${id(40)}',1,'Final');`);
  if (opts.guard !== false) await db.unsafe(migration);
  if (opts.dropLocks)
    for (const [t, tbl] of [
      ["trg_pairings_lock_enrollments_ins", "pairings"],
      ["trg_rounds_lock_bye_enrollment_ins", "rounds"],
      ["trg_player_round_state_lock_enrollments_ins", "player_round_state"],
      ["trg_playoff_players_lock_enrollments_ins", "playoff_players"],
      ["trg_playoff_matches_lock_enrollments_ins", "playoff_matches"],
    ])
      await db.unsafe(`drop trigger ${t} on public.${tbl}`);
  await db.close();
  return () => new SQL(url(name), { max: 1 });
}

/** Deterministically waits until `conn`'s backend is blocked on a lock. */
async function waitUntilBlocked(observer: SQL, pid: number) {
  for (let i = 0; i < 100; i++) {
    const [row] = await observer.unsafe(
      `select wait_event_type from pg_stat_activity where pid = ${pid}`,
    );
    if (row?.wait_event_type === "Lock") return true;
    await Bun.sleep(20);
  }
  return false;
}
async function pidOf(conn: SQL) {
  const [{ pid }] = await conn.unsafe("select pg_backend_pid() as pid");
  return pid as number;
}

// Every history write path, each referencing player id(3) (enrollment id(10)).
const writes: Record<string, string> = {
  pairing: `insert into public.pairings(round_id,board_number,white_player_id,black_player_id) values('${id(20)}',1,'${id(3)}','${id(4)}')`,
  bye: `insert into public.rounds(tournament_id,round_number,bye_player_id) values('${id(1)}',2,'${id(3)}')`,
  "round state": `insert into public.player_round_state(tournament_id,player_id,round_number,opponent_id) values('${id(1)}','${id(4)}',1,'${id(3)}')`,
  "playoff seed": `insert into public.playoff_players(playoff_id,player_id,seed) values('${id(40)}','${id(3)}',1)`,
  "playoff match": `insert into public.playoff_matches(playoff_round_id,board_number,white_player_id,black_player_id) values('${id(41)}',1,'${id(4)}','${id(3)}')`,
};
const removeSql = `delete from public.tournament_players where id='${id(10)}'`;
const orphanSql = `select
  (select count(*) from public.pairings where '${id(3)}' in (white_player_id, black_player_id))
  + (select count(*) from public.rounds where bye_player_id='${id(3)}')
  + (select count(*) from public.player_round_state where '${id(3)}' in (player_id, opponent_id))
  + (select count(*) from public.playoff_players where player_id='${id(3)}')
  + (select count(*) from public.playoff_matches where '${id(3)}' in (white_player_id, black_player_id, winner_player_id))
  as n`;

async function writerFirst(label: string, write: string, opts = {}) {
  const connect = await freshDb(opts);
  const writer = connect(), remover = connect(), observer = connect();
  await writer.unsafe("begin");
  await writer.unsafe(write);
  const removerPid = await pidOf(remover);
  const del = errOf(remover.unsafe(removeSql));
  const blocked = await waitUntilBlocked(observer, removerPid);
  await writer.unsafe("commit");
  const err = await del;
  const [{ n }] = await observer.unsafe("select count(*)::int n from public.tournament_players");
  await writer.close(); await remover.close(); await observer.close();
  return { blocked, err, enrolled: n };
}

async function removalFirst(label: string, write: string, opts = {}) {
  const connect = await freshDb(opts);
  const writer = connect(), remover = connect(), observer = connect();
  await remover.unsafe("begin");
  await remover.unsafe(removeSql);
  const writerPid = await pidOf(writer);
  const ins = errOf(writer.unsafe(write));
  const blocked = await waitUntilBlocked(observer, writerPid);
  await remover.unsafe("commit");
  const err = await ins;
  const [{ n }] = await observer.unsafe(orphanSql);
  await writer.close(); await remover.close(); await observer.close();
  return { blocked, err, orphans: Number(n) };
}

try {
  for (const [label, write] of Object.entries(writes)) {
    const a = await writerFirst(label, write);
    check(`${label} / writer first: removal waits on the writer's lock`, a.blocked);
    check(
      `${label} / writer first: removal refused (23503 tournament_player_history), entry kept`,
      constraintOf(a.err) === "tournament_player_history" && a.enrolled === 2,
      String(a.err?.message ?? "no error"),
    );

    const b = await removalFirst(label, write);
    check(`${label} / removal first: write waits on the removal's lock`, b.blocked);
    check(
      `${label} / removal first: write refused (23503 tournament_player_enrollment), no orphan history`,
      constraintOf(b.err) === "tournament_player_enrollment" && b.orphans === 0,
      `${b.err?.message ?? "no error"}; orphans=${b.orphans}`,
    );
  }

  // Identity re-pointing, writer first.
  {
    const connect = await freshDb();
    const writer = connect(), updater = connect(), observer = connect();
    await writer.unsafe("begin");
    await writer.unsafe(writes.pairing!);
    const pid = await pidOf(updater);
    const upd = errOf(updater.unsafe(`update public.tournament_players set player_id='${id(7)}' where id='${id(10)}'`));
    const blocked = await waitUntilBlocked(observer, pid);
    await writer.unsafe("commit");
    const err = await upd;
    check("identity update / writer first: waits on the writer", blocked);
    check("identity update / writer first: refused (tournament_player_history)", constraintOf(err) === "tournament_player_history", String(err?.message ?? "no error"));
    await writer.close(); await updater.close(); await observer.close();
  }

  // Withdrawal first, pairing into the withdrawn round waits then is refused.
  {
    const connect = await freshDb();
    const arbiter = connect(), writer = connect(), observer = connect();
    await arbiter.unsafe("begin");
    await arbiter.unsafe(`update public.tournament_players set is_active=false, withdrawn_round=1 where id='${id(10)}'`);
    const pid = await pidOf(writer);
    const ins = errOf(writer.unsafe(writes.pairing!));
    const blocked = await waitUntilBlocked(observer, pid);
    await arbiter.unsafe("commit");
    const err = await ins;
    check("withdrawal first: pairing waits on the withdrawal", blocked);
    check("withdrawal first: pairing refused (tournament_player_eligibility)", constraintOf(err) === "tournament_player_eligibility", String(err?.message ?? "no error"));
    await arbiter.close(); await writer.close(); await observer.close();
  }

  // Pairing first, withdrawal waits then succeeds (board stays, as in the UI flow).
  {
    const connect = await freshDb();
    const writer = connect(), arbiter = connect(), observer = connect();
    await writer.unsafe("begin");
    await writer.unsafe(writes.pairing!);
    const pid = await pidOf(arbiter);
    const upd = errOf(arbiter.unsafe(`update public.tournament_players set is_active=false, withdrawn_round=1 where id='${id(10)}'`));
    const blocked = await waitUntilBlocked(observer, pid);
    await writer.unsafe("commit");
    const err = await upd;
    check("pairing first: withdrawal waits, then succeeds", blocked && err === null, String(err?.message ?? ""));
    await writer.close(); await arbiter.close(); await observer.close();
  }

  // Registration release (used by review/soft delete) after a concurrent writer.
  {
    const connect = await freshDb();
    const writer = connect(), releaser = connect(), observer = connect();
    await writer.unsafe("begin");
    await writer.unsafe(writes.pairing!);
    const pid = await pidOf(releaser);
    // Bun SQL queries are lazy; .then() starts it now so it can block.
    const rel = releaser
      .unsafe(`select public.release_tournament_enrollment('${id(10)}') as outcome`)
      .then((rows: any) => rows);
    const blocked = await waitUntilBlocked(observer, pid);
    await writer.unsafe("commit");
    const [{ outcome }] = await rel;
    const [{ is_active }] = await observer.unsafe(`select is_active from public.tournament_players where id='${id(10)}'`);
    check("registration release / writer first: waits, then withdraws instead of deleting", blocked && outcome === "withdrawn" && is_active === false, `outcome=${outcome} blocked=${blocked} is_active=${JSON.stringify(is_active)}`);
    await writer.close(); await releaser.close(); await observer.close();
  }

  // Controls: the previously failing scenarios, reproduced without the guard pieces.
  {
    const a = await writerFirst("control", writes.pairing!, { guard: false });
    check("control (no guard): writer first — removal succeeds and orphans history", a.err === null && a.enrolled === 1);
    const b = await removalFirst("control", writes.pairing!, { dropLocks: true });
    check("control (revision 2 behaviour, no writer validation): removal first — write succeeds and leaves orphan history", b.err === null && b.orphans === 1, `${b.err?.message ?? ""}; orphans=${b.orphans}`);
  }

  await admin.close();
} finally {
  try { run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]); } catch {}
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} of ${total} check(s) failed` : `\nAll ${total} concurrency checks passed`);
process.exit(failures ? 1 : 0);
