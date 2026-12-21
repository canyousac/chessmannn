// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PromoAdRotator } from "@/components/ads/PromoAdCard";
import { ChessManagerAIButton } from "@/components/ai/ChessManagerAIButton";
import { isFloatingAdVisible, useFloatingAdVisible } from "@/lib/ads/floating-ad-visibility";
import type { PromoAd } from "@/lib/ads/ads";

const ad = (id: string): PromoAd => ({
  id,
  name: `Ad ${id}`,
  advertiser: "uber",
  image_url: `https://cdn.example.com/${id}.jpg`,
  headline: `Headline ${id}`,
  cta_label: "Go",
  destination_url: "https://www.uber.com/",
  is_active: true,
  starts_at: null,
  ends_at: null,
  slots: ["PUBLIC_STANDINGS_TOP"],
});

/** Mirrors ChessManagerAIChat's launcher gating; records every visibility it rendered. */
const seen: boolean[] = [];
function Launcher() {
  const adVisible = useFloatingAdVisible();
  seen.push(adVisible);
  return adVisible ? null : <ChessManagerAIButton />;
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  window.sessionStorage.clear();
  seen.length = 0;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fab = () => screen.queryByRole("button", { name: "Ask Square AI" });

describe("Square AI hides while a floating sponsored card is visible", () => {
  it("hides while visible and returns on dismiss", () => {
    render(
      <>
        <PromoAdRotator ads={[ad("a")]} />
        <Launcher />
      </>,
    );
    expect(screen.getByTestId("promo-ad-card")).toBeTruthy();
    expect(fab()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close sponsored message" }));
    expect(screen.queryByTestId("promo-ad-card")).toBeNull();
    expect(fab()).not.toBeNull();
  });

  it("shows the launcher when no eligible ad exists", () => {
    render(
      <>
        <PromoAdRotator ads={[]} />
        <Launcher />
      </>,
    );
    expect(fab()).not.toBeNull();
    expect(isFloatingAdVisible()).toBe(false);
  });

  it("returns the launcher when the ad image fails", () => {
    const { container } = render(
      <>
        <PromoAdRotator ads={[ad("a")]} />
        <Launcher />
      </>,
    );
    act(() => {
      fireEvent.error(container.querySelector("img")!);
    });
    expect(fab()).not.toBeNull();
  });

  it("stays hidden without flashing while the next card replaces a dismissed one", () => {
    render(
      <>
        <PromoAdRotator ads={[ad("a"), ad("b")]} />
        <Launcher />
      </>,
    );
    seen.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Close sponsored message" }));
    expect(screen.getByText("Headline b")).toBeTruthy();
    expect(fab()).toBeNull();
    expect(seen.every((v) => v)).toBe(true);
  });

  it("scrolling and resizing do not toggle the launcher", () => {
    render(
      <>
        <PromoAdRotator ads={[ad("a")]} />
        <Launcher />
      </>,
    );
    act(() => {
      window.dispatchEvent(new Event("scroll"));
      window.dispatchEvent(new Event("resize"));
    });
    expect(fab()).toBeNull();
  });
});
