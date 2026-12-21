import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isAdEligible, isApprovedDestination, type PromoAd } from "@/lib/ads/ads";

const SQL = readFileSync("db/migrations/20261000000000_promo_ads.sql", "utf8");
const code = SQL.split("\n")
  .filter((l) => !l.trimStart().startsWith("--"))
  .join("\n");

/** The destination regex enforced by the database, run here in JS. */
function dbDestinationOk(url: string): boolean {
  const m = code.match(/_url ~\* '(\^https\?:\/\/\(\[a-z0-9\][^']+)'/);
  if (!m) throw new Error("destination regex not found in migration");
  const pattern = new RegExp(m[1]!.replace(/\\\\/g, "\\").replaceAll("[^[:space:]]", "\\S"), "i");
  return url.length <= 2048 && !/[\s\\]/.test(url) && pattern.test(url);
}

const ALLOWED = [
  "https://uber.com",
  "https://www.uber.com/in/en/ride/?x=1",
  "http://m.uber.com",
  "https://UBEREATS.com/store#a",
  "https://riders.uber.com:443/x",
];
const REJECTED = [
  "https://uber.com.example.org",
  "https://notuber.com",
  "https://evil.com/uber.com",
  "https://user@uber.com",
  "https://uber.com@evil.com",
  "https://uber.com\\@evil.com",
  "javascript:alert(1)",
  "ftp://uber.com",
  "https:// uber.com",
  "uber.com",
  "https://uber.co",
  "not a url",
];

describe("destination domains (database and server agree)", () => {
  it.each(ALLOWED)("allows %s", (u) => {
    expect(dbDestinationOk(u)).toBe(true);
    expect(isApprovedDestination(u)).toBe(true);
  });
  it.each(REJECTED)("rejects %s", (u) => {
    expect(dbDestinationOk(u)).toBe(false);
    expect(isApprovedDestination(u)).toBe(false);
  });
});

describe("schedule boundaries", () => {
  const now = new Date("2026-10-12T12:00:00.000Z");
  const ad: PromoAd = {
    id: "a",
    name: "a",
    advertiser: "uber",
    image_url: "https://x.supabase.co/storage/v1/object/public/promo-ads/a.jpg",
    headline: null,
    cta_label: "Go",
    destination_url: "https://www.uber.com/",
    is_active: true,
    starts_at: null,
    ends_at: null,
    slots: ["PUBLIC_PLAYER_TOP"],
  };
  it("is live exactly at starts_at (starts_at <= now)", () => {
    expect(isAdEligible({ ...ad, starts_at: now.toISOString() }, "PUBLIC_PLAYER_TOP", now)).toBe(
      true,
    );
  });
  it("is over exactly at ends_at (ends_at > now)", () => {
    expect(isAdEligible({ ...ad, ends_at: now.toISOString() }, "PUBLIC_PLAYER_TOP", now)).toBe(
      false,
    );
    expect(
      isAdEligible({ ...ad, ends_at: "2026-10-12T12:00:00.001Z" }, "PUBLIC_PLAYER_TOP", now),
    ).toBe(true);
  });
  it("matches the database read policy's comparisons", () => {
    expect(code).toContain("(starts_at is null or starts_at <= now())");
    expect(code).toContain("(ends_at is null or ends_at > now())");
  });
  it("accepts Supabase public storage URLs from the admin upload", () => {
    expect(isAdEligible(ad, "PUBLIC_PLAYER_TOP", now)).toBe(true);
  });
});

describe("migration is safe to rerun", () => {
  const policies = [...code.matchAll(/create policy "([^"]+)" on ([\w.]+)/g)];
  it("drops every policy it creates, by name and table, first", () => {
    expect(policies.length).toBe(9);
    for (const [, name, table] of policies) {
      const drop = code.indexOf(`drop policy if exists "${name}" on ${table};`);
      expect(drop, name).toBeGreaterThan(-1);
      expect(drop, name).toBeLessThan(code.indexOf(`create policy "${name}"`));
    }
  });
  it("only drops policies it owns", () => {
    for (const [, name] of code.matchAll(/drop policy if exists "([^"]+)"/g)) {
      expect(name!.startsWith("promo_ads_")).toBe(true);
    }
  });
  it("uses idempotent DDL", () => {
    expect(code).toMatch(/create table if not exists public\.promo_ads/);
    expect(code).toMatch(/create index if not exists/);
    expect(code).toMatch(/drop trigger if exists promo_ads_stamp/);
    expect(code).toMatch(/on conflict \(id\) do update/);
    expect(code).not.toMatch(/create function /);
    expect(code).toMatch(/if not exists \(\s*select 1 from pg_constraint/);
  });
});

describe("authorization", () => {
  it("fails fast when has_role(uuid, app_role) or the admin role is missing", () => {
    expect(code).toContain("to_regprocedure('public.has_role(uuid, public.app_role)') is null");
    expect(code).toContain("e.enumlabel = 'admin'");
  });
  it("gates every write policy on the global admin role", () => {
    const writes = [
      ...code.matchAll(/create policy "[^"]+" on [\w.]+ for (insert|update|delete)[\s\S]*?;/g),
    ];
    expect(writes.length).toBe(6);
    for (const [stmt] of writes) {
      expect(stmt).toContain("public.has_role(auth.uid(), 'admin')");
      expect(stmt).toContain("to authenticated");
      expect(stmt).not.toContain("is_org_member");
    }
  });
  it("gives anon read-only table access and no storage listing", () => {
    expect(code).toContain("revoke all on public.promo_ads from anon;");
    expect(code).toContain("grant select on public.promo_ads to anon;");
    expect(code).not.toMatch(/on storage\.objects for select\s+using/);
    expect(code).toMatch(
      /promo_ads_public_eligible[\s\S]*?is_active[\s\S]*?cardinality\(slots\) > 0/,
    );
  });
});
