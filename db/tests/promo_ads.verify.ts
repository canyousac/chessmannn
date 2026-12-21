// Manual check: runs the promo_ads migration 3x against an in-memory Postgres
// with Supabase-like auth/storage stubs and asserts every permission rule.
// Not part of the app build. Run from a scratch folder:
//   mkdir -p /tmp/pgl && cd /tmp/pgl && bun add @electric-sql/pglite
//   cp <repo>/db/tests/promo_ads.verify.ts . && MIGRATION=<repo>/db/migrations/20261000000000_promo_ads.sql bun promo_ads.verify.ts
/* eslint-disable */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";

const sql = readFileSync(
  process.env.MIGRATION ?? "db/migrations/20261000000000_promo_ads.sql",
  "utf8",
);
const db = new PGlite();
const ADMIN = "11111111-1111-1111-1111-111111111111";
const USER = "22222222-2222-2222-2222-222222222222";

await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema storage;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated;
grant usage on sequence storage.objects_id_seq to anon, authenticated;
create type public.app_role as enum ('admin','organizer','viewer');
create table public.user_roles(user_id uuid, role public.app_role);
create function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path = public as $$ select exists(select 1 from public.user_roles where user_id=_user_id and role=_role) $$;
insert into auth.users values ('${ADMIN}'),('${USER}');
insert into public.user_roles values ('${ADMIN}','admin'),('${USER}','organizer');
-- a pre-existing, unrelated policy that must survive
create policy "other_bucket_read" on storage.objects for select using (bucket_id='organization-logos');
`);

let pass = 0,
  fail = 0;
const ok = (label: string, cond: boolean) => {
  cond ? pass++ : fail++;
  console.log(cond ? "PASS" : "FAIL", label);
};

await db.exec(sql);
await db.exec(sql); // rerun
await db.exec(sql); // and again
const pol = await db.query<{ n: number }>(
  "select count(*)::int n from pg_policies where tablename='promo_ads'",
);
ok("table has exactly 5 policies after 3 runs", pol.rows[0].n === 5);
const spol = await db.query<{ n: number }>(
  "select count(*)::int n from pg_policies where schemaname='storage' and policyname like 'promo_ads_%'",
);
ok("storage has exactly 4 promo policies after 3 runs", spol.rows[0].n === 4);
const other = await db.query("select 1 from pg_policies where policyname='other_bucket_read'");
ok("unrelated storage policy preserved", other.rows.length === 1);
const cons = await db.query<{ n: number }>(
  "select count(*)::int n from pg_constraint where conrelid='public.promo_ads'::regclass and contype='c'",
);
ok("8 named checks, no duplicates", cons.rows[0].n === 8);

const dest = async (u: string) =>
  (await db.query<{ v: boolean }>("select public.promo_ad_destination_ok($1) v", [u])).rows[0].v;
for (const u of [
  "https://uber.com",
  "https://www.uber.com/in/en/ride/?x=1",
  "http://m.uber.com",
  "https://UBEREATS.com/store#a",
  "https://riders.uber.com:443/x",
])
  ok(`allow ${u}`, await dest(u));
for (const u of [
  "https://uber.com.example.org",
  "https://notuber.com",
  "https://evil.com/uber.com",
  "https://user@uber.com",
  "https://evil.com@uber.com",
  "https://uber.com@evil.com",
  "javascript:alert(1)",
  "ftp://uber.com",
  "https://-uber.com",
  "https://uber.com\\@evil.com",
  "https:// uber.com",
  "uber.com",
  "https://uber.co",
])
  ok(`reject ${u}`, !(await dest(u)));

async function as(
  role: "anon" | "authenticated",
  sub: string | null,
  q: string,
  p: unknown[] = [],
) {
  await db.exec(
    `reset role; select set_config('request.jwt.sub', '${sub ?? ""}', false); set role ${role};`,
  );
  try {
    return { rows: (await db.query(q, p)).rows, err: null as string | null };
  } catch (e) {
    return { rows: [], err: (e as Error).message };
  } finally {
    await db.exec("reset role;");
  }
}
const ins = (name: string, extra = "") =>
  `insert into public.promo_ads(name,image_url,destination_url,is_active,slots${extra ? "," + extra.split("=")[0] : ""}) values ('${name}','https://x.supabase.co/storage/v1/object/public/promo-ads/a.jpg','https://www.uber.com/',true,'{PUBLIC_STANDINGS_TOP}'${extra ? "," + extra.split("=")[1] : ""}) returning id, created_by`;

ok("anon cannot insert", !!(await as("anon", null, ins("a"))).err);
ok("organizer cannot insert", !!(await as("authenticated", USER, ins("a"))).err);
const r = await as("authenticated", ADMIN, ins("live"));
ok("admin can insert", !r.err);
ok("created_by forced to caller", (r.rows[0] as { created_by: string })?.created_by === ADMIN);
ok(
  "admin cannot insert lookalike destination",
  !!(
    await as(
      "authenticated",
      ADMIN,
      "insert into public.promo_ads(name,image_url,destination_url,slots) values ('x','https://a.b/c','https://uber.com.example.org','{}')",
    )
  ).err,
);
ok(
  "admin cannot insert unknown slot",
  !!(
    await as(
      "authenticated",
      ADMIN,
      "insert into public.promo_ads(name,image_url,destination_url,slots) values ('x','https://a.b/c','https://uber.com','{RANDOM}')",
    )
  ).err,
);
ok(
  "admin cannot insert http image",
  !!(
    await as(
      "authenticated",
      ADMIN,
      "insert into public.promo_ads(name,image_url,destination_url,slots) values ('x','http://a.b/c','https://uber.com','{}')",
    )
  ).err,
);

await db.exec(`
insert into public.promo_ads(name,image_url,destination_url,is_active,slots) values ('inactive','https://a.b/c','https://uber.com',false,'{PUBLIC_STANDINGS_TOP}');
insert into public.promo_ads(name,image_url,destination_url,is_active,slots) values ('unassigned','https://a.b/c','https://uber.com',true,'{}');
insert into public.promo_ads(name,image_url,destination_url,is_active,slots,ends_at) values ('expired','https://a.b/c','https://uber.com',true,'{PUBLIC_STANDINGS_TOP}',now() - interval '1 second');
insert into public.promo_ads(name,image_url,destination_url,is_active,slots,starts_at) values ('future','https://a.b/c','https://uber.com',true,'{PUBLIC_STANDINGS_TOP}',now() + interval '1 hour');
insert into public.promo_ads(name,image_url,destination_url,is_active,slots,starts_at,ends_at) values ('window','https://a.b/c','https://uber.com',true,'{PUBLIC_PLAYER_TOP}',now() - interval '1 hour',now() + interval '1 hour');
`);
const anonRead = await as("anon", null, "select name from public.promo_ads order by name");
ok(
  "anon sees only live + window",
  JSON.stringify(anonRead.rows.map((x) => (x as { name: string }).name)) === '["live","window"]',
);
const orgRead = await as("authenticated", USER, "select name from public.promo_ads");
ok("organizer sees only eligible", orgRead.rows.length === 2);
const adminRead = await as("authenticated", ADMIN, "select name from public.promo_ads");
ok("admin sees all 6", adminRead.rows.length === 6);
const upd = await as(
  "authenticated",
  USER,
  "update public.promo_ads set is_active=false returning id",
);
ok("organizer update affects nothing", upd.rows.length === 0);
const del = await as("anon", null, "delete from public.promo_ads returning id");
ok("anon delete denied", !!del.err || del.rows.length === 0);
const aupd = await as(
  "authenticated",
  ADMIN,
  "update public.promo_ads set created_by=null where name='live' returning created_by",
);
ok("admin update keeps created_by", (aupd.rows[0] as { created_by: string })?.created_by === ADMIN);
const adel = await as(
  "authenticated",
  ADMIN,
  "delete from public.promo_ads where name='inactive' returning id",
);
ok("admin can delete", adel.rows.length === 1);

ok(
  "anon cannot upload creative",
  !!(
    await as(
      "anon",
      null,
      "insert into storage.objects(bucket_id,name) values ('promo-ads','x.jpg')",
    )
  ).err,
);
ok(
  "organizer cannot upload creative",
  !!(
    await as(
      "authenticated",
      USER,
      "insert into storage.objects(bucket_id,name) values ('promo-ads','x.jpg')",
    )
  ).err,
);
ok(
  "admin can upload creative",
  !(
    await as(
      "authenticated",
      ADMIN,
      "insert into storage.objects(bucket_id,name) values ('promo-ads','x.jpg')",
    )
  ).err,
);
ok(
  "organizer cannot overwrite creative",
  (
    await as(
      "authenticated",
      USER,
      "update storage.objects set name='y' where bucket_id='promo-ads' returning id",
    )
  ).rows.length === 0,
);
ok(
  "organizer cannot delete creative",
  (
    await as(
      "authenticated",
      USER,
      "delete from storage.objects where bucket_id='promo-ads' returning id",
    )
  ).rows.length === 0,
);
ok(
  "anon cannot list creatives",
  (await as("anon", null, "select * from storage.objects where bucket_id='promo-ads'")).rows
    .length === 0,
);
const b = await db.query<{ public: boolean }>(
  "select public from storage.buckets where id='promo-ads'",
);
ok("bucket stays public for image URLs", b.rows[0].public === true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
