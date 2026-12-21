import { describe, expect, it } from "vitest";
import { adPushBlocker, isAdEligible, type PromoAd } from "@/lib/ads/ads";
import { isCampaignLive, pushBlocker, type PromoCampaign } from "@/lib/ads/campaigns";

const now = new Date("2026-10-13T12:00:00Z");
const ad: PromoAd = {
  id: "a",
  name: "n",
  advertiser: "uber",
  image_url: "https://x.com/i.png",
  headline: null,
  cta_label: "Go",
  destination_url: "https://uber.com/x",
  is_active: false,
  starts_at: null,
  ends_at: null,
  slots: ["PUBLIC_TOURNAMENT_TOP"],
};
const camp: PromoCampaign = {
  id: "c",
  name: "n",
  image_url: "https://x.com/i.png",
  headline: "h",
  body: null,
  cta_label: "Go",
  destination_url: "https://example.com",
  starts_at: null,
  ends_at: null,
  activation: "draft",
  pushed_at: null,
  stopped_at: null,
  archived_at: null,
};

describe("push now", () => {
  it("floating card pushes without a start time and becomes eligible", () => {
    expect(adPushBlocker(ad, now)).toBeNull();
    expect(isAdEligible({ ...ad, is_active: true }, "PUBLIC_TOURNAMENT_TOP", now)).toBe(true);
  });
  it("rejects expired cards and non-approved hosts", () => {
    expect(adPushBlocker({ ...ad, ends_at: "2026-10-01T00:00:00Z" }, now)).toMatch(/end/);
    expect(adPushBlocker({ ...ad, destination_url: "https://evil.com" }, now)).not.toBeNull();
  });
  it("draft without start never shows; pushed without start shows", () => {
    expect(isCampaignLive(camp, now)).toBe(false);
    expect(pushBlocker(camp, now)).toBeNull();
    expect(isCampaignLive({ ...camp, activation: "pushed" }, now)).toBe(true);
  });
  it("future schedule waits; push keeps schedule; expired rejected; stop hides", () => {
    const sched = { ...camp, activation: "scheduled" as const, starts_at: "2026-11-01T00:00:00Z" };
    expect(isCampaignLive(sched, now)).toBe(false);
    expect(isCampaignLive({ ...sched, activation: "pushed" }, now)).toBe(true);
    expect(pushBlocker({ ...camp, ends_at: "2026-10-01T00:00:00Z" }, now)).toMatch(/end/);
    expect(isCampaignLive({ ...camp, activation: "stopped" }, now)).toBe(false);
  });
});
