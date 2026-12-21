// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { RegistrationReferenceLanding } from "@/components/registration/public/RegistrationReferenceLanding";
import type { PublicLandingTarget } from "@/components/registration/public/PublicEventLanding";
import { DEFAULT_EVENT_BANNER } from "@/lib/events/default-banner";

vi.mock("@/components/registration/public/RegistrationReferenceShell", () => ({
  RegistrationReferenceShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const target: PublicLandingTarget = {
  type: "event",
  category: "Event",
  title: "Chess event",
  bannerUrl: null,
  date: null,
  startTime: null,
  endTime: null,
  location: { venue: null, city: null },
  eventType: null,
  languages: [],
  description: null,
  terms: null,
  directionsUrl: null,
  organizer: {
    name: "Chess club",
    avatarUrl: null,
    verified: false,
    tagline: null,
    instagramUrl: null,
    websiteUrl: null,
  },
  registration: { status: "open", priceLabel: null, contactPhone: null, contactEmail: null },
};
function poster(bannerUrl: string | null) {
  render(
    <RegistrationReferenceLanding
      target={{ ...target, bannerUrl }}
      onRegister={vi.fn()}
      onShare={vi.fn()}
      onDirections={vi.fn()}
    />,
  );
  const image = screen.getByRole("region", { name: "Event poster" }).querySelector("img");
  if (!image) throw new Error("Missing poster image");
  return image;
}
describe("public registration banner fallback", () => {
  it.each([null, "", "  "])("shows the SVG when banner is %s", (url) => {
    expect(poster(url).getAttribute("src")).toBe(DEFAULT_EVENT_BANNER);
  });
  it("preserves organizer artwork and falls back on image failure", () => {
    const image = poster("https://example.com/banner.jpg");
    expect(image.getAttribute("src")).toBe("https://example.com/banner.jpg");
    fireEvent.error(image);
    expect(image.getAttribute("src")).toBe(DEFAULT_EVENT_BANNER);
    fireEvent.error(image);
    expect(image.getAttribute("src")).toBe(DEFAULT_EVENT_BANNER);
  });
});
