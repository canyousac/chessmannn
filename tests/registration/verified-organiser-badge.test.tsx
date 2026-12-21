// @vitest-environment jsdom
// End-to-end data connection for the "Verified organiser" badge:
// saved branding document → parseBranding → landing target → public page.

import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";

import {
  PublicEventLanding,
  type PublicLandingTarget,
} from "@/components/registration/public/PublicEventLanding";
import {
  buildEventLandingTarget,
  buildTournamentLandingTarget,
} from "@/lib/registration/publicLandingTarget";
import { parseBranding } from "@/lib/events/registration-branding";

window.matchMedia =
  window.matchMedia ||
  ((query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList);

const event = {
  name: "City Open",
  description: null,
  venue: null,
  city: null,
  country: null,
  start_date: null,
  end_date: null,
  status: "published",
};

function brandingWith(verified: boolean) {
  return parseBranding({
    host: { logo: null, name: "Acme Chess", tagline: "Since 2010", verified },
  });
}

function eventTarget(verified: boolean): PublicLandingTarget {
  return buildEventLandingTarget({
    event,
    form: null,
    branding: brandingWith(verified),
    priceLabel: null,
    acceptingSubmissions: true,
  });
}

function tokenView(tournament: { name: string; status: string } | null) {
  return {
    form: {
      name: "Form",
      description: null,
      venue: null,
      entry_fee: null,
      contact_name: null,
      contact_email: null,
      rules: null,
    },
    event: {
      name: "City Open",
      venue: null,
      city: null,
      country: null,
      start_date: null,
      end_date: null,
      status: "published",
    },
    tournament,
    organization: { name: "Acme Chess" },
    availability: { state: "open" },
    acceptingSubmissions: true,
  };
}

afterEach(cleanup);

describe("verified organiser badge", () => {
  it("carries the saved toggle into the event landing target", () => {
    expect(eventTarget(true).organizer.verified).toBe(true);
    expect(eventTarget(false).organizer.verified).toBe(false);
  });

  it("defaults to visible when the saved document predates the toggle", () => {
    const branding = parseBranding({ host: { name: "Acme Chess" } });
    expect(branding.host.verified).toBe(true);
  });

  it("renders the badge on the public page when the toggle is on", () => {
    render(<PublicEventLanding target={eventTarget(true)} onRegister={() => {}} />);
    expect(screen.getByText(/verified organiser/i)).toBeTruthy();
  });

  it("hides the badge when the toggle is off", () => {
    render(<PublicEventLanding target={eventTarget(false)} onRegister={() => {}} />);
    expect(screen.queryByText(/verified organiser/i)).toBeNull();
  });

  it("honours the toggle for event forms opened through /register/{token}", () => {
    const target = buildTournamentLandingTarget({
      view: tokenView(null),
      branding: brandingWith(true),
    });
    expect(target.organizer.verified).toBe(true);
  });

  it("leaves tournament registration behaviour unchanged", () => {
    const target = buildTournamentLandingTarget({
      view: tokenView({ name: "U12", status: "published" }),
      branding: brandingWith(true),
    });
    expect(target.organizer.verified).toBe(false);
  });
});

describe("registration terms", () => {
  it("expands the organizer's terms and lets visitors collapse them again", () => {
    render(
      <PublicEventLanding
        target={{ ...eventTarget(true), terms: "Entry rules and conditions" }}
        onRegister={() => {}}
        onShare={() => {}}
        onDirections={() => {}}
      />,
    );
    const readMore = screen.getByRole("button", { name: "Read more" });
    expect(readMore.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(readMore);
    const showLess = screen.getByRole("button", { name: "Show less" });
    expect(showLess.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(showLess);
    expect(screen.getByRole("button", { name: "Read more" }).getAttribute("aria-expanded")).toBe(
      "false",
    );
  });
});

describe("registration schedule", () => {
  it("does not show an end row when the event starts and ends on the same day", () => {
    render(
      <PublicEventLanding
        target={{ ...eventTarget(true), date: "Sun 11 Oct 2026" }}
        onRegister={() => {}}
      />,
    );

    expect(screen.getByText("Starts")).toBeTruthy();
    expect(screen.queryByText("Ends")).toBeNull();
  });
});

describe("registered players strip", () => {
  it("shows the assigned player avatars and the hidden remainder", () => {
    render(
      <PublicEventLanding
        target={{
          ...eventTarget(true),
          attendees: {
            total: 7,
            people: [
              { id: "p1", name: "Aarav", avatarUrl: "https://example.test/a.png" },
              { id: "p2", name: "Bea", avatarUrl: null },
              { id: "p3", name: "Chen", avatarUrl: null },
              { id: "p4", name: "Dia", avatarUrl: null },
            ],
          },
        }}
        onRegister={() => {}}
      />,
    );

    const strip = screen.getByRole("img", { name: "7 registered players" });
    expect(strip).toBeTruthy();
    expect(strip.querySelectorAll(".stk-av")).toHaveLength(4);
    expect(strip.textContent).toContain("+3");
  });
});
