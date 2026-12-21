// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  SEEN_STORAGE_KEY,
  __resetMemorySeen,
  campaignStatus,
  isCampaignDestinationOk,
  isCampaignLive,
  markSeen,
  nextCampaign,
  parseSeen,
  pushBlocker,
  readSeen,
  type PromoCampaign,
} from "@/lib/ads/campaigns";
import { campaignInputSchema } from "@/services/ads/campaigns.functions";

const NOW = new Date("2026-10-12T10:00:00Z");
const base: PromoCampaign = {
  id: "a",
  name: "A",
  image_url: "https://cdn.example.com/a.jpg",
  headline: "Ride",
  body: null,
  cta_label: "Go",
  destination_url: "https://www.uber.com/",
  starts_at: null,
  ends_at: null,
  activation: "draft",
  pushed_at: null,
  stopped_at: null,
  archived_at: null,
};
const c = (p: Partial<PromoCampaign>) => ({ ...base, ...p });

describe("campaign lifecycle", () => {
  it("draft and stopped are never live", () => {
    expect(isCampaignLive(c({}), NOW)).toBe(false);
    expect(isCampaignLive(c({ activation: "stopped", pushed_at: NOW.toISOString() }), NOW)).toBe(
      false,
    );
    expect(campaignStatus(c({}), NOW)).toBe("Draft");
    expect(campaignStatus(c({ activation: "stopped" }), NOW)).toBe("Inactive");
  });
  it("scheduled goes live at start and stops at end", () => {
    const s = c({
      activation: "scheduled",
      starts_at: "2026-10-12T11:00:00Z",
      ends_at: "2026-10-12T12:00:00Z",
    });
    expect(isCampaignLive(s, NOW)).toBe(false);
    expect(campaignStatus(s, NOW)).toBe("Scheduled");
    expect(isCampaignLive(s, new Date("2026-10-12T11:00:00Z"))).toBe(true);
    expect(isCampaignLive(s, new Date("2026-10-12T12:00:00Z"))).toBe(false);
    expect(campaignStatus(s, new Date("2026-10-12T12:00:00Z"))).toBe("Expired");
  });
  it("manual push is live before its schedule start but still honours end time", () => {
    const p = c({
      activation: "pushed",
      pushed_at: NOW.toISOString(),
      starts_at: "2026-10-13T00:00:00Z",
      ends_at: "2026-10-14T00:00:00Z",
    });
    expect(isCampaignLive(p, NOW)).toBe(true);
    expect(isCampaignLive(p, new Date("2026-10-14T00:00:00Z"))).toBe(false);
  });
  it("refuses to push expired, archived or invalid campaigns", () => {
    expect(pushBlocker(c({ ends_at: "2026-10-01T00:00:00Z" }), NOW)).not.toBeNull();
    expect(pushBlocker(c({ archived_at: NOW.toISOString() }), NOW)).not.toBeNull();
    expect(pushBlocker(c({ destination_url: "http://www.uber.com" }), NOW)).not.toBeNull();
    expect(pushBlocker(c({}), NOW)).toBeNull();
  });
  it("scheduled save requires a start time", () => {
    const {
      id: _id,
      activation: _a,
      pushed_at: _p,
      stopped_at: _s,
      archived_at: _r,
      ...fields
    } = base;
    const input = { ...fields, starts_at: null, ends_at: null, mode: "scheduled" };
    expect(campaignInputSchema.safeParse(input).success).toBe(false);
    expect(campaignInputSchema.safeParse({ ...input, mode: "draft" }).success).toBe(true);
  });
});

describe("destinations", () => {
  it("accepts custom and Uber https destinations", () => {
    for (const ok of [
      "https://chessmanager.in",
      "https://www.chessmanager.in/sponsor",
      "https://example.com/campaign?id=123",
      "https://www.uber.com/",
      "https://www.ubereats.com/",
      "https://riders.uber.com/x",
    ])
      expect(isCampaignDestinationOk(ok), ok).toBe(true);
  });
  it("rejects unsafe or malformed destinations", () => {
    for (const bad of [
      "http://uber.com",
      "http://chessmanager.in",
      "javascript:alert(1)",
      "data:text/html,<b>x</b>",
      "ftp://example.com",
      "https://",
      "https:///path",
      "https://user@uber.com",
      "https://user:password@example.com",
      "https://localhost/x",
      "https://127.0.0.1/",
      "https://-bad.com",
      "https://bad-.com",
      "https://exa mple.com",
      "https://example.com\\@evil.org",
      "https://example..com",
      "not a url",
    ])
      expect(isCampaignDestinationOk(bad), bad).toBe(false);
  });
  it("floating cards keep the Uber-only allowlist", async () => {
    const { isApprovedDestination } = await import("@/lib/ads/ads");
    expect(isApprovedDestination("https://chessmanager.in")).toBe(false);
    expect(isApprovedDestination("https://uber.com.evil.org")).toBe(false);
    expect(isApprovedDestination("https://www.uber.com/")).toBe(true);
  });
  it("create, edit and push apply the same rule", () => {
    const {
      id: _id,
      activation: _a,
      pushed_at: _p,
      stopped_at: _s,
      archived_at: _r,
      ...fields
    } = base;
    const input = { ...fields, mode: "draft" as const };
    for (const [url, ok] of [
      ["https://chessmanager.in", true],
      ["http://chessmanager.in", false],
      ["https://user:pw@example.com", false],
    ] as const) {
      expect(campaignInputSchema.safeParse({ ...input, destination_url: url }).success).toBe(ok);
      expect(
        campaignInputSchema.safeParse({
          ...input,
          id: "00000000-0000-4000-8000-000000000000",
          destination_url: url,
        }).success,
      ).toBe(ok);
      expect(pushBlocker(c({ destination_url: url }), NOW) === null).toBe(ok);
      expect(
        isCampaignLive(
          c({ activation: "pushed", pushed_at: NOW.toISOString(), destination_url: url }),
          NOW,
        ),
      ).toBe(ok);
    }
  });
  it("database rule is format-specific", () => {
    const sql = readFileSync(
      "db/migrations/20261013000000_promo_campaign_destinations.sql",
      "utf8",
    );
    expect(sql).toMatch(/check \(public\.promo_campaign_destination_ok\(destination_url\)\)/);
    expect(sql).toMatch(/and public\.promo_campaign_destination_ok\(c\.destination_url\)/);
    expect(sql).not.toMatch(/alter table public\.promo_ads/);
  });
});

describe("priority and once-per-visitor", () => {
  beforeEach(() => {
    localStorage.clear();
    __resetMemorySeen();
  });
  const A = c({ id: "a", activation: "pushed", pushed_at: "2026-10-12T09:00:00Z" });
  const B = c({ id: "b", activation: "pushed", pushed_at: "2026-10-12T09:30:00Z" });
  const S = c({ id: "s", activation: "scheduled", starts_at: "2026-10-12T09:45:00Z" });

  it("latest push wins, one at a time, seen campaigns skipped", () => {
    expect(nextCampaign([A, S, B], new Set())?.id).toBe("b");
    expect(nextCampaign([A, S, B], new Set(["b"]))?.id).toBe("a");
    expect(nextCampaign([A, B, S], new Set(["a", "b"]))?.id).toBe("s");
    expect(nextCampaign([A], new Set(["a"]))).toBeNull();
  });
  it("seeing A does not hide B, and survives a reload (storage)", () => {
    markSeen("a");
    markSeen("a");
    __resetMemorySeen();
    const seen = readSeen();
    expect(seen.has("a")).toBe(true);
    expect(seen.has("b")).toBe(false);
    expect(parseSeen(localStorage.getItem(SEEN_STORAGE_KEY))).toEqual(["a"]);
  });
  it("malformed storage never throws", () => {
    localStorage.setItem(SEEN_STORAGE_KEY, "{not json");
    expect(readSeen().size).toBe(0);
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify({ x: 1 }));
    expect(() => markSeen("a")).not.toThrow();
    expect(readSeen().has("a")).toBe(true);
  });
});

describe("migration security", () => {
  const sql = readFileSync("db/migrations/20261001000000_promo_campaigns.sql", "utf8")
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
  it("no public table access; writes are admin-only", () => {
    expect(sql).toMatch(/revoke all on public\.promo_campaigns from anon, authenticated/);
    expect(sql).not.toMatch(/grant [^;]*on public\.promo_campaigns to anon/);
    for (const op of ["select", "insert", "update", "delete"])
      expect(sql).toMatch(
        new RegExp(`promo_campaigns_admin_${op}[\\s\\S]*?has_role\\(auth\\.uid\\(\\), 'admin'\\)`),
      );
  });
  it("signals carry no campaign data and are read-only for the public", () => {
    const table = sql.match(
      /create table if not exists public\.promo_campaign_signals \(([\s\S]*?)\);/,
    )![1]!;
    expect(table).not.toMatch(/campaign_id|headline|name/);
    expect(sql).toMatch(/grant select on public\.promo_campaign_signals to anon, authenticated;/);
    expect(sql).not.toMatch(
      /grant (insert|update|delete|all)[^;]*promo_campaign_signals to (anon|authenticated)/,
    );
  });
});

describe("public-only mounting", () => {
  it("overlay is never mounted under authenticated screens except the admin preview", async () => {
    const { execSync } = await import("node:child_process");
    const hits = execSync("grep -rl 'PublicFullPageCampaign' src/routes || true")
      .toString()
      .trim()
      .split("\n");
    expect(hits.sort()).toEqual(["src/routes/event.$slug.tsx", "src/routes/t.$slug.index.tsx"]);
  });
});
