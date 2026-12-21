import { describe, expect, it } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  DEFAULT_SOCIAL_IMAGE,
  buildEventSocialMeta,
  eventSocialMetaTags,
  resolveSocialImage,
  toPlainText,
  buildEventDescription,
} from "@/lib/events/social-meta";
import {
  SOCIAL_PREVIEW_HEIGHT,
  SOCIAL_PREVIEW_QUALITY,
  SOCIAL_PREVIEW_WIDTH,
  toSocialPreviewUrl,
} from "@/lib/events/social-preview";

const ORIGIN = "https://vishalchessacademy.chessmanager.in";

function tagsFor(input: Parameters<typeof buildEventSocialMeta>[0]) {
  const tags = eventSocialMetaTags(buildEventSocialMeta(input));
  const byKey = new Map<string, string>();
  for (const tag of tags) {
    if ("title" in tag) byKey.set("title", tag.title);
    else if ("name" in tag) byKey.set(tag.name, tag.content);
    else byKey.set(tag.property, tag.content);
  }
  return byKey;
}

const baseEvent = {
  slug: "chess-connect-blitz",
  name: "Chess Connect Blitz",
  description: "A one-day blitz festival for all rating groups.",
  city: "Chennai",
  origin: ORIGIN,
};

describe("public event social metadata", () => {
  it("emits the full social tag set", () => {
    const tags = tagsFor({ ...baseEvent, bannerUrl: `${ORIGIN}/banner.jpg` });
    for (const key of [
      "title",
      "description",
      "og:title",
      "og:description",
      "og:type",
      "og:url",
      "og:site_name",
      "og:image",
      "og:image:alt",
      "twitter:card",
      "twitter:title",
      "twitter:description",
      "twitter:image",
      "twitter:image:alt",
    ]) {
      expect(tags.get(key), key).toBeTruthy();
    }
    expect(tags.get("twitter:card")).toBe("summary_large_image");
    expect(tags.get("og:site_name")).toBe("ChessManager");
    expect(tags.get("og:title")).toBe("Chess Connect Blitz");
    expect(tags.get("og:description")).toContain("blitz festival");
    expect(tags.get("twitter:title")).toBe(tags.get("og:title"));
    expect(tags.get("twitter:description")).toBe(tags.get("og:description"));
  });

  it("CASE 1: uses the event banner for og:image and twitter:image", () => {
    const banner = "https://cdn.example.com/event-banners/org/blitz.jpg";
    const tags = tagsFor({ ...baseEvent, bannerUrl: banner, organizationLogoUrl: "/logo.png" });
    expect(tags.get("og:image")).toBe(banner);
    expect(tags.get("twitter:image")).toBe(banner);
    expect(resolveSocialImage({ ...baseEvent, bannerUrl: banner }).source).toBe("event");
  });

  it("CASE 2: falls back to the organization logo", () => {
    const logo = "https://cdn.example.com/organization-logos/org/logo.png";
    const tags = tagsFor({ ...baseEvent, bannerUrl: null, organizationLogoUrl: logo });
    expect(tags.get("og:image")).toBe(logo);
    expect(tags.get("twitter:image")).toBe(logo);
  });

  it("CASE 3: falls back to the ChessManager branded card, never a favicon", () => {
    const tags = tagsFor({ ...baseEvent, bannerUrl: null, organizationLogoUrl: null });
    expect(tags.get("og:image")).toBe(`${ORIGIN}${DEFAULT_SOCIAL_IMAGE}`);
    expect(tags.get("twitter:image")).toBe(`${ORIGIN}${DEFAULT_SOCIAL_IMAGE}`);
    expect(tags.get("og:image")).not.toMatch(/favicon|lovable/i);
    expect(tags.get("og:image:width")).toBe("1200");
    expect(tags.get("og:image:height")).toBe("630");
  });

  it("ignores favicon-like and Lovable images in the chain", () => {
    const tags = tagsFor({
      ...baseEvent,
      bannerUrl: "/favicon.svg",
      organizationLogoUrl: "https://lovable.dev/icon.png",
    });
    expect(tags.get("og:image")).toBe(`${ORIGIN}${DEFAULT_SOCIAL_IMAGE}`);
  });

  it("CASE 4: og:url follows the current origin, with no hardcoded academy domain", () => {
    const other = tagsFor({ ...baseEvent, origin: "https://other-academy.chessmanager.in" });
    expect(other.get("og:url")).toBe(
      "https://other-academy.chessmanager.in/register/event/chess-connect-blitz",
    );
    const src = readFileSync(join(process.cwd(), "src/lib/events/social-meta.ts"), "utf8");
    expect(src).not.toMatch(/vishalchessacademy/);
  });

  it("CASE 5: strips markup and collapses whitespace in descriptions", () => {
    const tags = tagsFor({
      ...baseEvent,
      description: '<script>alert("x")</script>Blitz &  <b>rapid</b>\n sections',
    });
    const description = tags.get("og:description")!;
    expect(description).not.toContain("<");
    expect(description).not.toContain(">");
    expect(description).not.toMatch(/\n/);
    expect(description).toContain("rapid");
    expect(toPlainText("<p>a</p>  <p>b</p>")).toBe("a b");
  });

  it("falls back to a sensible description when the event has none", () => {
    const tags = tagsFor({ ...baseEvent, description: null });
    expect(tags.get("og:description")).toContain("Chess Connect Blitz");
  });

  it("resolves metadata server-side in the route head, not in an effect", () => {
    const route = readFileSync(join(process.cwd(), "src/routes/register.event.$slug.tsx"), "utf8");
    expect(route).toContain("loader:");
    expect(route).toContain("getPublicEventSocialMeta");
    expect(route).toContain("eventSocialMetaTags(loaderData");
    expect(route).not.toMatch(/twitter:card["']?\s*,\s*content:\s*["']summary["']/);
  });
});

describe("social preview image optimization", () => {
  const object = "https://proj.supabase.co/storage/v1/object/public/event-banners/org/banner.png";

  it("CASE 1: converts a stored event banner into a social-preview rendition", () => {
    const tags = tagsFor({ ...baseEvent, bannerUrl: object });
    const image = tags.get("og:image")!;
    // The tag points at the compact-JPEG proxy, which forwards the rendition.
    expect(image).toContain("/api/public/share-image.jpg?src=");
    const decoded = decodeURIComponent(image);
    expect(decoded).toContain("/storage/v1/render/image/public/event-banners/org/banner.png");
    expect(decoded).not.toContain("/object/public/");
    expect(tags.get("twitter:image")).toBe(image);
  });

  it("CASE 2: the rendition is 1200x630 (~1.91:1) and declares its size", () => {
    const { url } = toSocialPreviewUrl(object);
    const params = new URL(url).searchParams;
    expect(params.get("width")).toBe("1200");
    expect(params.get("height")).toBe("630");
    expect(params.get("resize")).toBe("cover");
    expect(SOCIAL_PREVIEW_WIDTH / SOCIAL_PREVIEW_HEIGHT).toBeCloseTo(1.91, 1);
    const tags = tagsFor({ ...baseEvent, bannerUrl: object });
    expect(tags.get("og:image:width")).toBe("1200");
    expect(tags.get("og:image:height")).toBe("630");
  });

  it("CASE 3: requests a compressed rendition and ships a <1MB fallback card", () => {
    expect(new URL(toSocialPreviewUrl(object).url).searchParams.get("quality")).toBe(
      String(SOCIAL_PREVIEW_QUALITY),
    );
    const bytes = statSync(join(process.cwd(), "public", DEFAULT_SOCIAL_IMAGE)).size;
    expect(bytes).toBeLessThan(1024 * 1024);
  });

  it("CASE 6: a square organization logo is composed, not stretched", () => {
    const logo = "https://proj.supabase.co/storage/v1/object/public/organization-logos/o/l.png";
    const tags = tagsFor({ ...baseEvent, bannerUrl: null, organizationLogoUrl: logo });
    const image = tags.get("og:image")!;
    // The proxy URL carries the rendition in its src parameter.
    const src = new URL(image).searchParams.get("src") ?? "";
    expect(new URL(src).searchParams.get("resize")).toBe("contain");
    expect(src).toContain("/render/image/public/organization-logos/");
  });

  it("leaves non-storage images untouched and omits unknown dimensions", () => {
    const tags = tagsFor({ ...baseEvent, bannerUrl: "https://cdn.example.com/b.jpg" });
    expect(tags.get("og:image")).toBe("https://cdn.example.com/b.jpg");
    expect(tags.get("og:image:width")).toBeUndefined();
  });

  it("never emits Lovable branding in the social image chain", () => {
    for (const input of [
      { ...baseEvent, bannerUrl: object },
      { ...baseEvent, bannerUrl: null, organizationLogoUrl: null },
    ]) {
      expect(tagsFor(input).get("og:image")).not.toMatch(/lovable|favicon/i);
    }
  });
});

describe("dynamic event description", () => {
  it("CASE 6: builds a 120-160 char description from real event data", () => {
    const description = buildEventDescription({
      ...baseEvent,
      description: null,
      organizationName: "Vishal Chess Academy",
      venue: "Nehru Indoor Stadium",
      startDate: "2026-09-12",
      endDate: "2026-09-14",
    });
    expect(description.length).toBeGreaterThanOrEqual(120);
    expect(description.length).toBeLessThanOrEqual(160);
    expect(description).toContain("Chess Connect Blitz");
    expect(description).toContain("Vishal Chess Academy");
    expect(description).toMatch(/Sept? 2026/);
    expect(description).toMatch(/Register online/);
  });

  it("keeps a rich organizer description as written", () => {
    const own = "A".repeat(200);
    expect(buildEventDescription({ ...baseEvent, description: own })).toContain("AAA");
  });

  it("does not fabricate a registration CTA for closed events", () => {
    const description = buildEventDescription({
      ...baseEvent,
      description: null,
      registrationOpen: false,
      organizationName: "Chennai Chess Club",
    });
    expect(description).not.toMatch(/Register online/);
    expect(description).toContain("Chess Connect Blitz");
  });

  it("CASE 8: different events and organizations get independent metadata", () => {
    const a = tagsFor({
      ...baseEvent,
      slug: "a-open",
      name: "A Open",
      organizationName: "Org A",
      description: null,
    });
    const b = tagsFor({
      ...baseEvent,
      slug: "b-open",
      name: "B Open",
      organizationName: "Org B",
      description: null,
    });
    expect(a.get("og:title")).not.toBe(b.get("og:title"));
    expect(a.get("og:description")).not.toBe(b.get("og:description"));
    expect(a.get("og:url")).not.toBe(b.get("og:url"));
  });
});
