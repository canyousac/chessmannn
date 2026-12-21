// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PromoAdCard } from "@/components/ads/PromoAdCard";
import type { PromoAd } from "@/lib/ads/ads";

const ad: PromoAd = {
  id: "swipe",
  name: "Delivery",
  advertiser: "Uber",
  image_url: "https://cdn.example.com/ad.jpg",
  headline: "Delivery",
  cta_label: "Visit",
  destination_url: "https://uber.com",
  is_active: true,
  starts_at: null,
  ends_at: null,
  slots: ["PUBLIC_STANDINGS_TOP"],
};
beforeEach(() => {
  sessionStorage.clear();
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
describe("reference popup gestures", () => {
  it("dismisses on a downward swipe and remembers dismissal", () => {
    render(<PromoAdCard ad={ad} />);
    const card = screen.getByTestId("promo-ad-card");
    fireEvent.touchStart(card, { touches: [{ clientX: 30, clientY: 30 }] });
    fireEvent.touchEnd(card, { changedTouches: [{ clientX: 32, clientY: 110 }] });
    expect(screen.queryByTestId("promo-ad-card")).toBeNull();
    expect(sessionStorage.getItem("cm-promo-dismissed:swipe")).toBe("1");
  });
  it("does not dismiss for horizontal or upward gestures", () => {
    render(<PromoAdCard ad={ad} />);
    const card = screen.getByTestId("promo-ad-card");
    fireEvent.touchStart(card, { touches: [{ clientX: 30, clientY: 30 }] });
    fireEvent.touchEnd(card, { changedTouches: [{ clientX: 200, clientY: 110 }] });
    expect(screen.getByTestId("promo-ad-card")).toBeTruthy();
  });
});
