import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { buildEventSocialMeta, eventSocialMetaTags } from "@/lib/events/social-meta";

const ORIGIN = "https://chessmanager.in";
const SOCIAL = "https://proj.supabase.co/storage/v1/object/public/event-banners/org/social.png";

function tags(input: Parameters<typeof buildEventSocialMeta>[0]) {
  const map = new Map<string, string>();
  for (const t of eventSocialMetaTags(buildEventSocialMeta(input))) {
    if ("name" in t) map.set(t.name, t.content);
    else if ("property" in t) map.set(t.property, t.content);
  }
  return map;
}

describe("tournament registration share preview", () => {
  const base = { slug: "tok123456", path: "/register/tok123456", name: "Kingsman", origin: ORIGIN };

  it("emits og and twitter tags with the public registration URL", () => {
    const t = tags({ ...base, socialImageUrl: SOCIAL, socialTitle: "Kingsman Open" });
    expect(t.get("og:title")).toBe("Kingsman Open");
    expect(t.get("og:description")).toBeTruthy();
    const share = `${ORIGIN}/api/public/share-image.jpg?src=${encodeURIComponent(SOCIAL)}`;
    expect(t.get("og:image")).toBe(share);
    expect(t.get("twitter:image")).toBe(share);
    expect(t.get("og:url")).toBe(`${ORIGIN}/register/tok123456`);
    expect(t.get("twitter:card")).toBe("summary_large_image");
  });

  it("falls back to the tournament name when no social title is set", () => {
    expect(tags(base).get("og:title")).toBe("Kingsman");
  });

  it("is resolved in the route loader so it is in the server HTML", () => {
    const src = readFileSync(join(process.cwd(), "src/routes/register.$token.tsx"), "utf8");
    expect(src).toContain("loader: ({ params }) => getPublicFormSocialMeta");
    expect(src).toContain("eventSocialMetaTags(");
    expect(src).toContain('rel: "canonical"');
  });
});
