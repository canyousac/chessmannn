// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PublicFeaturedEventCard } from "@/components/public/PublicFeaturedEventCard";
import type { FeaturedEvent } from "@/lib/events/featured-events";

afterEach(cleanup);
const item: FeaturedEvent = {
  id: "feature",
  kind: "event",
  target_id: "event",
  name: "Visha chess",
  slug: "visha-chess",
  date: "2026-12-13",
  status: "published",
  available: true,
};

describe("public featured registration cards", () => {
  it("opens the associated registration rather than results", () => {
    render(
      <PublicFeaturedEventCard
        item={{ ...item, registration_path: "/register/event/visha-chess" }}
      />,
    );
    expect(
      screen
        .getByRole("link", {
          name: "Visha chess. Event, 13 Dec 2026. Registration open. Register.",
        })
        .getAttribute("href"),
    ).toBe("/register/event/visha-chess");
  });
  it("shows the open status pill and primary register action", () => {
    render(
      <PublicFeaturedEventCard
        item={{ ...item, registration_path: "/register/event/visha-chess" }}
      />,
    );
    expect(screen.getByText("Registration open")).toBeTruthy();
    expect(screen.getByText("Register")).toBeTruthy();
  });
  it("shows not-opened status when a visitor clicks a card without registration", () => {
    render(<PublicFeaturedEventCard item={{ ...item, registration_path: null }} />);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Visha chess. Event, 13 Dec 2026. Registrations not opened yet. View event.",
      }),
    );
    expect(screen.getByRole("status").textContent).toBe(
      "Registrations have not opened for Visha chess yet.",
    );
    expect(screen.queryByRole("link")).toBeNull();
  });
  it("marks past events as ended", () => {
    render(
      <PublicFeaturedEventCard
        item={{ ...item, date: "2020-01-01", registration_path: "/register/event/visha-chess" }}
      />,
    );
    expect(screen.getByText("Ended")).toBeTruthy();
    expect(screen.getByText("View event")).toBeTruthy();
  });
});
