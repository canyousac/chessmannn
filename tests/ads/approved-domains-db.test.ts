import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const MIGRATION = readFileSync(
  "db/migrations/20261109000000_promo_ad_approved_domains.sql",
  "utf8",
);

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function public.has_role(uuid, text) returns boolean language sql as 'select true';
    create function public.promo_ad_slots_ok(text[]) returns boolean language sql as 'select true';
    create function public.promo_ad_image_ok(text) returns boolean language sql as 'select true';
    create table public.promo_ads (id serial, destination_url text not null, image_url text,
      is_active boolean, slots text[], starts_at timestamptz, ends_at timestamptz,
      constraint promo_ads_destination_ok check (destination_url ~* 'uber'));
  `);
  await db.exec(MIGRATION);
  return db;
}
const ok = async (db: PGlite, url: string) =>
  (await db.query<{ v: boolean }>("select public.promo_ad_destination_approved($1) v", [url]))
    .rows[0]!.v;

describe("approved domains in the database", () => {
  it("keeps Uber, needs approval for unpuzzle.club, and blocks spoofing", async () => {
    const db = await setup();
    expect(await ok(db, "https://uber.com/")).toBe(true);
    expect(await ok(db, "https://unpuzzle.club/")).toBe(false);
    await expect(
      db.query("insert into public.promo_ads (destination_url) values ('https://unpuzzle.club/')"),
    ).rejects.toThrow(/not approved/);
    await db.query(
      "insert into public.promo_ad_approved_domains (domain) values ('unpuzzle.club')",
    );
    expect(await ok(db, "https://unpuzzle.club/")).toBe(true);
    expect(await ok(db, "http://app.unpuzzle.club/x")).toBe(true);
    for (const bad of [
      "https://unpuzzle.club.evil.test/",
      "https://evilunpuzzle.club/",
      "https://unpuzzle.club@evil.test/",
      "javascript:alert(1)",
      "https://127.0.0.1/",
    ])
      expect(await ok(db, bad), bad).toBe(false);
    await db.query(
      "insert into public.promo_ads (destination_url) values ('https://unpuzzle.club/')",
    );
    await expect(
      db.query("insert into public.promo_ads (destination_url) values ('javascript:alert(1)')"),
    ).rejects.toThrow(/valid/);
  });
  it("rollback aborts while a non-Uber card exists", async () => {
    const db = await setup();
    await db.exec(
      `create function public.promo_ad_destination_ok(_url text) returns boolean language sql as $$ select _url ~* '^https?://([a-z0-9-]+\\.)*(uber|ubereats)\\.com' $$;`,
    );
    await db.query(
      "insert into public.promo_ad_approved_domains (domain) values ('unpuzzle.club')",
    );
    await db.query(
      "insert into public.promo_ads (destination_url) values ('https://unpuzzle.club/')",
    );
    const down = readFileSync(
      "db/rollbacks/20261109000000_promo_ad_approved_domains_down.sql",
      "utf8",
    );
    await expect(db.exec(down)).rejects.toThrow(/rollback aborted/);
    await db.query("delete from public.promo_ads where destination_url like '%unpuzzle%'");
    await db.exec(down);
  });
});
