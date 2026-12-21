// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PromoAdCard, PromoAdRotator } from "@/components/ads/PromoAdCard";
import {
  isAdEligible,
  isApprovedDestination,
  pickAdForSlots,
  pickAdsForSlots,
  slotsForPublicEvent,
  slotsForPublicTab,
  type PromoAd,
} from "@/lib/ads/ads";

const NOW = new Date("2026-10-12T12:00:00Z");
const base: PromoAd = {
  id: "a1",
  name: "Uber rides",
  advertiser: "uber",
  image_url: "https://cdn.example.com/uber.jpg",
  headline: "Ride to the venue",
  cta_label: "Get a ride",
  destination_url: "https://www.uber.com/in/en/ride/",
  is_active: true,
  starts_at: null,
  ends_at: null,
  slots: ["PUBLIC_STANDINGS_TOP"],
};

beforeEach(() => {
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
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ad slots per public tab", () => {
  it("shows tournament-page ads on the public event chooser, without including tab-only ads", () => {
    const slots = slotsForPublicEvent();
    expect(slots).toEqual(["PUBLIC_TOURNAMENT_TOP", "PUBLIC_TOURNAMENT_BOTTOM"]);
    const eventAd = { ...base, id: "event-ad", slots: ["PUBLIC_TOURNAMENT_TOP"] };
    expect(pickAdsForSlots([base, eventAd], slots, NOW).map((ad) => ad.id)).toEqual(["event-ad"]);
  });
  it("maps each tab to its own slots", () => {
    expect(slotsForPublicTab("results")).toEqual([
      "PUBLIC_STANDINGS_TOP",
      "PUBLIC_STANDINGS_MIDDLE",
    ]);
    expect(slotsForPublicTab("players")).toEqual(["PUBLIC_PLAYER_TOP"]);
    expect(slotsForPublicTab("pairings")).toEqual([
      "PUBLIC_TOURNAMENT_TOP",
      "PUBLIC_TOURNAMENT_BOTTOM",
    ]);
  });
  it("a standings ad does not appear on the players tab", () => {
    expect(pickAdForSlots([base], slotsForPublicTab("players"), NOW)).toBeNull();
    expect(pickAdForSlots([base], slotsForPublicTab("results"), NOW)?.id).toBe("a1");
  });
});

describe("eligibility", () => {
  it("rejects inactive, expired, future and unassigned ads", () => {
    expect(isAdEligible({ ...base, is_active: false }, "PUBLIC_STANDINGS_TOP", NOW)).toBe(false);
    expect(
      isAdEligible({ ...base, ends_at: "2026-10-01T00:00:00Z" }, "PUBLIC_STANDINGS_TOP", NOW),
    ).toBe(false);
    expect(
      isAdEligible({ ...base, starts_at: "2026-11-01T00:00:00Z" }, "PUBLIC_STANDINGS_TOP", NOW),
    ).toBe(false);
    expect(isAdEligible({ ...base, slots: [] }, "PUBLIC_STANDINGS_TOP", NOW)).toBe(false);
    expect(isAdEligible(base, "PUBLIC_STANDINGS_TOP", NOW)).toBe(true);
  });
  it("only allows approved http(s) destinations", () => {
    expect(isApprovedDestination("https://www.uber.com/x")).toBe(true);
    expect(isApprovedDestination("https://m.uber.com")).toBe(true);
    expect(isApprovedDestination("javascript:alert(1)")).toBe(false);
    expect(isApprovedDestination("https://uber.com.evil.io")).toBe(false);
    expect(isApprovedDestination("https://user:pw@uber.com")).toBe(false);
  });
});

describe("PromoAdCard", () => {
  it("opens the destination safely in a new tab", () => {
    render(<PromoAdCard ad={base} />);
    const cta = screen.getByRole("link", { name: /Get a ride/ });
    expect(cta.getAttribute("href")).toBe(base.destination_url);
    expect(cta.getAttribute("target")).toBe("_blank");
    expect(cta.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText("Sponsored")).toBeTruthy();
  });
  it("closes without navigating and stays closed for the session", () => {
    render(<PromoAdCard ad={base} />);
    fireEvent.click(screen.getByRole("button", { name: "Close sponsored message" }));
    expect(screen.queryByTestId("promo-ad-card")).toBeNull();
    cleanup();
    render(<PromoAdCard ad={base} />);
    expect(screen.queryByTestId("promo-ad-card")).toBeNull();
  });
  it("hides itself when the image fails to load", () => {
    render(<PromoAdCard ad={base} />);
    fireEvent.error(screen.getByRole("img"));
    expect(screen.queryByTestId("promo-ad-card")).toBeNull();
  });
  it("preserves dismissal by Escape", () => {
    render(<PromoAdCard ad={base} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Close sponsored message" }), {
      key: "Escape",
    });
    expect(screen.queryByTestId("promo-ad-card")).toBeNull();
    expect(window.sessionStorage.getItem("cm-promo-dismissed:a1")).toBe("1");
  });
  // The domain allowlist is enforced by the server and database read policy;
  // the card itself refuses unsafe or malformed links.
  it.each(["javascript:alert(1)", "https://user@uber.com/", "data:text/html,x"])(
    "never renders an unsafe destination %s",
    (destination_url) => {
      render(<PromoAdCard ad={{ ...base, destination_url }} />);
      expect(screen.queryByTestId("promo-ad-card")).toBeNull();
    },
  );
  it("stays visible over plain tournament content (regression)", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.testid === "promo-ad-card"
        ? new DOMRect(604, 400, 400, 200)
        : new DOMRect(0, 0, 1000, 1000);
    });
    render(
      <>
        <div className="tournament-public">
          <main>
            <section>Results table</section>
            <footer>Last updated</footer>
          </main>
        </div>
        <PromoAdCard ad={base} />
      </>,
    );
    expect(screen.getByRole("complementary", { name: "Sponsored" })).toBeTruthy();
  });
  it("falls back to bottom-left when bottom-right covers a control, and hides only when both do", async () => {
    let buttons: DOMRect[] = [new DOMRect(900, 450, 48, 48)];
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.dataset.testid === "promo-ad-card") return new DOMRect(604, 400, 400, 200);
      const i = Number(this.dataset.i);
      return Number.isFinite(i) ? (buttons[i] ?? new DOMRect()) : new DOMRect();
    });
    const { container } = render(
      <>
        <div className="tournament-public">
          <main>
            <header style={{ position: "sticky" }}>
              <button data-i="0">A</button>
              <button data-i="1">B</button>
            </header>
          </main>
        </div>
        <PromoAdCard ad={base} />
      </>,
    );
    const card = () => container.querySelector("[data-testid='promo-ad-card']")!;
    expect(card().getAttribute("data-corner")).toBe("left");
    buttons = [new DOMRect(900, 450, 48, 48), new DOMRect(100, 450, 48, 48)];
    fireEvent.scroll(window);
    await waitFor(() => expect(card().getAttribute("data-corner")).toBe("hidden"));
    expect(screen.queryByRole("complementary", { name: "Sponsored" })).toBeNull();
    expect(window.sessionStorage.getItem("cm-promo-dismissed:a1")).toBeNull();
    buttons = [];
    fireEvent.scroll(window);
    await waitFor(() => expect(card().getAttribute("data-corner")).toBe("right"));
  });
});

describe("scrolling stability", () => {
  it("ignores controls that scroll with the page, so scrolling never hides the card", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.testid === "promo-ad-card"
        ? new DOMRect(604, 400, 400, 200)
        : new DOMRect(0, 420, 1280, 60);
    });
    const { container } = render(
      <>
        <div className="tournament-public">
          <main>
            <header>
              <button>Results</button>
            </header>
            <input aria-label="Search player" />
          </main>
        </div>
        <PromoAdCard ad={base} />
      </>,
    );
    for (let i = 0; i < 5; i++) fireEvent.scroll(window);
    await new Promise((r) => setTimeout(r, 50));
    expect(
      container.querySelector("[data-testid='promo-ad-card']")?.getAttribute("data-corner"),
    ).toBe("right");
  });
});

describe("multiple active ads", () => {
  const second: PromoAd = { ...base, id: "a2", name: "Uber Eats", headline: "Order food" };
  it("returns both overlapping-schedule ads in slot priority, without duplicates", () => {
    const all = [
      { ...base, slots: ["PUBLIC_STANDINGS_MIDDLE", "PUBLIC_STANDINGS_TOP"] },
      { ...second, starts_at: "2026-10-01T00:00:00Z", ends_at: "2026-12-01T00:00:00Z" },
    ];
    expect(pickAdsForSlots(all, slotsForPublicTab("results"), NOW).map((a) => a.id)).toEqual([
      "a1",
      "a2",
    ]);
  });
  it("uses each ad's own placement slots", () => {
    const ads = [
      { ...base, slots: ["PUBLIC_PLAYER_TOP"] },
      { ...second, slots: ["PUBLIC_TOURNAMENT_TOP"] },
    ];
    expect(pickAdForSlots(ads, slotsForPublicTab("players"), NOW)?.id).toBe("a1");
    expect(pickAdForSlots(ads, slotsForPublicTab("pairings"), NOW)?.id).toBe("a2");
    expect(pickAdForSlots(ads, slotsForPublicTab("results"), NOW)).toBeNull();
  });
  it("shows exactly one card and moves to the next ad when the first image fails", async () => {
    render(<PromoAdRotator ads={[base, second]} />);
    expect(screen.getAllByTestId("promo-ad-card")).toHaveLength(1);
    fireEvent.error(screen.getByRole("img"));
    await waitFor(() => expect(screen.getByText("Order food")).toBeTruthy());
    expect(screen.getAllByTestId("promo-ad-card")).toHaveLength(1);
  });
  it("closing the first ad shows the second without a reload", async () => {
    render(<PromoAdRotator ads={[base, second]} />);
    fireEvent.click(screen.getByRole("button", { name: "Close sponsored message" }));
    await waitFor(() => expect(screen.getByText("Order food")).toBeTruthy());
    expect(screen.getAllByTestId("promo-ad-card")).toHaveLength(1);
  });
  it("keeps one card when switching from pairings to results slots", () => {
    const { rerender } = render(<PromoAdRotator ads={[base]} />);
    rerender(<PromoAdRotator ads={[second]} />);
    expect(screen.getAllByTestId("promo-ad-card")).toHaveLength(1);
    expect(screen.getByText("Order food")).toBeTruthy();
  });
  it("skips a dismissed ad for the next eligible one", () => {
    window.sessionStorage.setItem("cm-promo-dismissed:a1", "1");
    render(<PromoAdRotator ads={[base, second]} />);
    expect(screen.getByText("Order food")).toBeTruthy();
  });
  it("renders nothing when no ad is eligible", () => {
    render(<PromoAdRotator ads={[]} />);
    expect(screen.queryByTestId("promo-ad-card")).toBeNull();
  });
});
