import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  adPushBlocker,
  destinationProblem,
  isSafeDestinationUrl,
  normalizeDomain,
  type PromoAd,
} from "@/lib/ads/ads";
import { approvedDomainInput } from "@/services/ads/ads.functions";

const HOSTS = ["uber.com", "ubereats.com", "unpuzzle.club"];

describe("destination validation with an admin-approved list", () => {
  it("accepts https://unpuzzle.club/ once approved", () => {
    expect(destinationProblem("https://unpuzzle.club/", HOSTS)).toBeNull();
  });
  it("rejects https://unpuzzle.club/ as unapproved under the built-in list", () => {
    expect(destinationProblem("https://unpuzzle.club/")).toBe("unapproved");
  });
  it("accepts https://uber.com/", () => {
    expect(destinationProblem("https://uber.com/", HOSTS)).toBeNull();
  });
  it("accepts a valid http URL", () => {
    expect(destinationProblem("http://www.unpuzzle.club/play?x=1", HOSTS)).toBeNull();
  });
  it.each([
    "not a url",
    "https://",
    "https:// unpuzzle.club",
    "unpuzzle.club",
    "https://127.0.0.1/",
  ])("rejects malformed %s as invalid", (u) =>
    expect(destinationProblem(u, HOSTS)).toBe("invalid"),
  );
  it("rejects an unapproved domain", () => {
    expect(destinationProblem("https://example.org/", HOSTS)).toBe("unapproved");
  });
  it.each(["javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "ftp://uber.com"])(
    "rejects unsafe scheme %s",
    (u) => expect(destinationProblem(u, HOSTS)).toBe("unsafe_scheme"),
  );
  it.each([
    "https://unpuzzle.club.evil.test/",
    "https://evilunpuzzle.club/",
    "https://unpuzzle.club@evil.test/",
    "https://evil.test/unpuzzle.club",
    "https://evil.test?u=unpuzzle.club",
  ])("blocks spoofing %s", (u) => expect(destinationProblem(u, HOSTS)).not.toBeNull());
  it("allows true subdomains of an approved domain", () => {
    expect(destinationProblem("https://app.unpuzzle.club/", HOSTS)).toBeNull();
  });
  it("public card safety check is shape-only", () => {
    expect(isSafeDestinationUrl("https://unpuzzle.club/")).toBe(true);
    expect(isSafeDestinationUrl("javascript:alert(1)")).toBe(false);
  });
  it("push blocker names the unapproved domain problem", () => {
    const ad = {
      destination_url: "https://example.org/",
      image_url: "https://x.test/a.jpg",
      slots: ["PUBLIC_PLAYER_TOP"],
      starts_at: null,
      ends_at: null,
    } as unknown as PromoAd;
    expect(adPushBlocker(ad, new Date(), HOSTS)).toMatch(/not approved/);
  });
});

describe("approved domain input", () => {
  it("normalizes case and trailing dot", () => {
    expect(normalizeDomain("UnPuzzle.Club.")).toBe("unpuzzle.club");
    expect(approvedDomainInput.parse({ domain: " Unpuzzle.club " }).domain).toBe("unpuzzle.club");
  });
  it.each([
    "https://unpuzzle.club",
    "unpuzzle.club/x",
    "localhost",
    "1.2.3.4",
    "a@b.com",
    "-x.com",
  ])("rejects %s", (d) => expect(() => approvedDomainInput.parse({ domain: d })).toThrow());
});

describe("database migration", () => {
  const sql = readFileSync("db/migrations/20261109000000_promo_ad_approved_domains.sql", "utf8");
  it("seeds the existing Uber domains and keeps admin-only writes", () => {
    expect(sql).toContain("('uber.com'), ('ubereats.com')");
    for (const kind of ["insert", "delete"])
      expect(sql).toMatch(
        new RegExp(
          `for ${kind} to authenticated\\s+(with check|using) \\(public\\.has_role\\(auth\\.uid\\(\\), 'admin'\\)\\)`,
        ),
      );
  });
  it("matches domains on a dot boundary, not by substring", () => {
    expect(sql).toContain("h = d.domain or right(h, char_length(d.domain) + 1) = '.' || d.domain");
    expect(sql).not.toMatch(/like '%'/i);
  });
});
