import { describe, expect, it } from "vitest";
import {
  createFeaturedSchema,
  featureExistingSchema,
  featuredHref,
  featuredPublicSource,
  featuredRegistrationPath,
} from "@/lib/events/featured-events";

const source = { kind: "event", id: "11111111-1111-4111-8111-111111111111" };

describe("featured events", () => {
  it("accepts linked events and standalone tournaments with an optional date", () => {
    for (const kind of ["event", "tournament"]) {
      const parsed = createFeaturedSchema.parse({ source, kind, name: "Summer Rapid", date: null });
      expect(parsed.source).toEqual(source);
      expect(parsed.kind).toBe(kind);
      expect(parsed.date).toBeNull();
    }
  });
  it("enforces the reference name minimum and maximum", () => {
    expect(
      createFeaturedSchema.safeParse({ source, kind: "event", name: "A", date: null }).success,
    ).toBe(false);
    expect(
      createFeaturedSchema.safeParse({ source, kind: "event", name: "A".repeat(61), date: null })
        .success,
    ).toBe(false);
    expect(
      createFeaturedSchema.parse({ source, kind: "event", name: " AB ", date: null }).name,
    ).toBe("AB");
  });
  it("resolves public results and both registration entry points to the same source family", () => {
    expect(featuredPublicSource("/event/summer")).toEqual({ kind: "event", key: "summer" });
    expect(featuredPublicSource("/t/rapid/")).toEqual({ kind: "tournament", key: "rapid" });
    expect(featuredPublicSource("/register/event/summer")).toEqual({
      kind: "event-registration",
      key: "summer",
    });
    expect(featuredPublicSource("/register/form-token")).toEqual({
      kind: "registration",
      key: "form-token",
    });
    expect(featuredPublicSource("/events/private-id")).toBeNull();
  });
  it("links featured targets to their public page without changing event section membership", () => {
    const item = {
      id: "link",
      target_id: "target",
      name: "Summer",
      slug: "summer",
      date: null,
      status: "published",
      available: true,
    };
    expect(featuredHref({ ...item, kind: "event" })).toBe("/event/summer");
    expect(featuredHref({ ...item, kind: "tournament" })).toBe("/t/summer");
  });
  const target = {
    id: "link",
    kind: "event" as const,
    target_id: "target",
    name: "Summer",
    slug: "summer",
    date: null,
    status: "published",
    available: true,
  };
  it("opens the associated event registration form", () => {
    expect(
      featuredRegistrationPath(target, [
        {
          event_id: "target",
          tournament_id: null,
          public_token: "event-token",
          status: "published",
        },
      ]),
    ).toBe("/register/event/summer");
  });
  it("opens the associated standalone tournament registration form", () => {
    expect(
      featuredRegistrationPath({ ...target, kind: "tournament" }, [
        {
          event_id: null,
          tournament_id: "target",
          public_token: "rapid-token",
          status: "published",
        },
      ]),
    ).toBe("/register/rapid-token");
  });
  it("does not open registration when it is not enabled", () => {
    expect(featuredRegistrationPath(target, [])).toBeNull();
    expect(
      featuredRegistrationPath(target, [
        { event_id: "target", tournament_id: null, public_token: "private-token", status: "draft" },
      ]),
    ).toBeNull();
  });
  it("never chooses another featured target's registration form", () => {
    expect(
      featuredRegistrationPath({ ...target, kind: "tournament" }, [
        {
          event_id: null,
          tournament_id: "other",
          public_token: "other-token",
          status: "published",
        },
      ]),
    ).toBeNull();
  });
});

describe("feature existing target", () => {
  it("links an existing event or tournament by id without a name or date", () => {
    for (const kind of ["event", "tournament"]) {
      const parsed = featureExistingSchema.parse({ source, kind, target_id: source.id });
      expect(parsed.source).toEqual(source);
      expect(parsed.kind).toBe(kind);
      expect(parsed.target_id).toBe(source.id);
    }
  });
  it("rejects an unknown kind or a non-uuid target", () => {
    expect(
      featureExistingSchema.safeParse({ source, kind: "club", target_id: source.id }).success,
    ).toBe(false);
    expect(
      featureExistingSchema.safeParse({ source, kind: "event", target_id: "not-a-uuid" }).success,
    ).toBe(false);
  });
});
