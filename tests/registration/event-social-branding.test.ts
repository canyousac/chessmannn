import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  buildEventDescription,
  buildEventSocialMeta,
  eventSocialMetaTags,
  resolveSocialImage,
  DEFAULT_SOCIAL_IMAGE,
} from "@/lib/events/social-meta";
import { emptyBranding, parseBranding } from "@/lib/events/registration-branding";
import {
  SOCIAL_DESCRIPTION_TARGET,
  describeAspectRatio,
  isAcceptedSocialImageType,
} from "@/lib/events/social-image";

const ORIGIN = "https://academy.chessmanager.in";
const SOCIAL = "https://proj.supabase.co/storage/v1/object/public/event-banners/org/social.png";
const BANNER = "https://proj.supabase.co/storage/v1/object/public/event-banners/org/banner.png";

function tagsFor(input: Parameters<typeof buildEventSocialMeta>[0]) {
  const map = new Map<string, string>();
  for (const tag of eventSocialMetaTags(buildEventSocialMeta(input))) {
    if ("title" in tag) map.set("title", tag.title);
    else if ("name" in tag) map.set(tag.name, tag.content);
    else map.set(tag.property, tag.content);
  }
  return map;
}

const base = {
  slug: "men-championship",
  name: "Men champion ship",
  description: null,
  organizationName: "Vishal Chess Academy",
  origin: ORIGIN,
};

describe("event social branding persistence", () => {
  it("1 & 2: stores and reloads the social block on the branding document", () => {
    const stored = {
      hero: { desktop: BANNER, tablet: null, mobile: null },
      social: {
        image: SOCIAL,
        title: "Custom title",
        description: "Custom description",
        cta: "Register Now",
      },
    };
    const parsed = parseBranding(stored);
    expect(parsed.social.image).toBe(SOCIAL);
    expect(parsed.social.title).toBe("Custom title");
    expect(parsed.social.description).toBe("Custom description");
    expect(parsed.social.cta).toBe("Register Now");
    // Existing branding behaviour is untouched.
    expect(parsed.hero.desktop).toBe(BANNER);
  });

  it("degrades to fallbacks when no social block exists", () => {
    expect(parseBranding({}).social).toEqual(emptyBranding.social);
    expect(parseBranding(null).social.image).toBeNull();
  });

  it("the save schema accepts the social block", () => {
    const schema = readFileSync(
      join(process.cwd(), "src/services/registration/brandingSchema.ts"),
      "utf8",
    );
    expect(schema).toContain("social");
    expect(schema).toContain("cta");
    const save = readFileSync(
      join(process.cwd(), "src/services/registration/formBranding.functions.ts"),
      "utf8",
    );
    expect(save).toContain("brandingDocumentSchema");
    expect(save).toContain("registration_branding");
  });

  it("11: branding is scoped per registration form/organization through the existing RLS path", () => {
    const src = readFileSync(
      join(process.cwd(), "src/services/registration/formBranding.functions.ts"),
      "utf8",
    );
    expect(src).toContain("requireSupabaseAuth");
    expect(src).toContain("context.supabase");
    // Writes target the form row only, never the event document.
    expect(src).toContain('.from("registration_forms")');
    expect(src).toContain('.eq("id", data.formId)');
    const editor = readFileSync(
      join(process.cwd(), "src/components/registration/branding/RegistrationBrandingEditor.tsx"),
      "utf8",
    );
    // Uploads stay under the organization folder enforced by the storage policy.
    expect(editor).toContain("${organizationId}/${formId}-social-");
    expect(editor).toContain('const BUCKET = "event-banners"');
    // The editor lives in Registration -> Details, not on the event page.
    const settings = readFileSync(
      join(process.cwd(), "src/routes/_authenticated/registrations.$formId.details.tsx"),
      "utf8",
    );
    expect(settings).toContain("RegistrationBrandingEditor");
    expect(settings).toContain("Registration page branding");
  });
});

describe("public social metadata priority", () => {
  it("3: a custom social image wins over the banner and is used verbatim", () => {
    const tags = tagsFor({ ...base, bannerUrl: BANNER, socialImageUrl: SOCIAL });
    // Same picture, served through the compact share endpoint (never cropped).
    const share = `${ORIGIN}/api/public/share-image.jpg?src=${encodeURIComponent(SOCIAL)}`;
    expect(tags.get("og:image")).toBe(share);
    expect(tags.get("twitter:image")).toBe(share);
    expect(tags.get("og:image")).not.toContain("render");
    expect(resolveSocialImage({ ...base, socialImageUrl: SOCIAL }).source).toBe("custom");
  });

  it("4: removing the social image restores the existing fallback chain", () => {
    const withBanner = tagsFor({ ...base, bannerUrl: BANNER, socialImageUrl: null });
    expect(withBanner.get("og:image")).toContain(
      encodeURIComponent("/render/image/public/event-banners/"),
    );
    const none = tagsFor({ ...base, bannerUrl: null, organizationLogoUrl: null });
    expect(none.get("og:image")).toBe(`${ORIGIN}${DEFAULT_SOCIAL_IMAGE}`);
  });

  it("5 & 6: social title overrides og/twitter title, else the event name", () => {
    expect(tagsFor({ ...base, socialTitle: "Men Championship 2026" }).get("og:title")).toBe(
      "Men Championship 2026",
    );
    expect(tagsFor({ ...base, socialTitle: "Men Championship 2026" }).get("twitter:title")).toBe(
      "Men Championship 2026",
    );
    expect(tagsFor(base).get("og:title")).toBe("Men champion ship");
  });

  it("7: an organizer description is used exactly, never regenerated", () => {
    const own = "Open to all rated men players.";
    const tags = tagsFor({ ...base, socialDescription: own });
    expect(tags.get("og:description")).toBe(own);
    expect(tags.get("twitter:description")).toBe(own);
    expect(tags.get("description")).toBe(own);
  });

  it("8 & 12: the generated fallback stays concise and invents nothing", () => {
    const description = buildEventDescription(base);
    expect(description).toContain("Men champion ship");
    expect(description).toContain("Vishal Chess Academy");
    expect(description.length).toBeLessThanOrEqual(SOCIAL_DESCRIPTION_TARGET);
    expect(description).not.toMatch(/\d{4}/); // no invented dates
    expect(description).not.toMatch(/venue|fee/i);
  });

  it("9 & 10: twitter:card and og:site_name are preserved", () => {
    const tags = tagsFor({ ...base, socialImageUrl: SOCIAL });
    expect(tags.get("twitter:card")).toBe("summary_large_image");
    expect(tags.get("og:site_name")).toBe("ChessManager");
    expect(tags.get("og:url")).toBe(`${ORIGIN}/register/event/men-championship`);
  });

  it("the public loader feeds the social overrides from branding", () => {
    const src = readFileSync(
      join(process.cwd(), "src/services/events/eventSocialMeta.server.ts"),
      "utf8",
    );
    expect(src).toContain("socialImageUrl: branding.social.image");
    expect(src).toContain("socialTitle: branding.social.title");
    expect(src).toContain("socialDescription: branding.social.description");
  });
});

describe("social image validation", () => {
  it("accepts PNG, JPG and WebP only", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) {
      expect(isAcceptedSocialImageType(type)).toBe(true);
    }
    expect(isAcceptedSocialImageType("image/gif")).toBe(false);
    expect(isAcceptedSocialImageType(undefined)).toBe(false);
  });

  it("warns softly on off-ratio images without blocking them", () => {
    expect(describeAspectRatio(1200, 630).recommended).toBe(true);
    const odd = describeAspectRatio(1983, 793);
    expect(odd.recommended).toBe(false);
    expect(odd.label).toBe("1983 × 793");
  });

  it("the CTA field is preview-only and never becomes a meta tag", () => {
    const tags = eventSocialMetaTags(buildEventSocialMeta({ ...base, socialImageUrl: SOCIAL }));
    expect(JSON.stringify(tags)).not.toMatch(/cta|call to action/i);
  });
});
