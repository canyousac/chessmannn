// @vitest-environment jsdom
// The official WhatsApp mark is part of every "join community" call to action.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { CommunityWhatsapp } from "@/components/registration/public/CommunityWhatsapp";
import { RegistrationReferenceLanding } from "@/components/registration/public/RegistrationReferenceLanding";
import { StatusConfirmation } from "@/components/registration/public/status/StatusConfirmation";
import type { PublicLandingTarget } from "@/components/registration/public/PublicEventLanding";
import { resolveConfirmation } from "@/lib/registration/confirmation";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

vi.mock("@/components/registration/public/RegistrationReferenceShell", () => ({
  RegistrationReferenceShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/public/PublicResultsHeader", () => ({
  PublicResultsHeader: () => null,
}));
vi.mock("@/components/ticket", () => ({ TicketQr: () => null }));

const WA = "https://chat.whatsapp.com/AbCdEf123";

/** The official mark: the bubble outline, then the handset, both currentColor. */
function expectMarkBeforeText(container: HTMLElement, text: string) {
  const link = [...container.querySelectorAll("a")].find((anchor) =>
    anchor.textContent?.includes(text),
  );
  if (!link) throw new Error(`Missing join link: ${text}`);
  const mark = link.querySelector("svg");
  if (!mark) throw new Error(`No WhatsApp mark inside: ${text}`);
  expect(mark.getAttribute("viewBox")).toBe("0 0 31 30");
  expect(mark.getAttribute("aria-hidden")).toBe("true");
  expect(mark.querySelectorAll("path")).toHaveLength(2);
  expect(mark.querySelector("path")?.getAttribute("d")).toMatch(/^M30\.31 14\.32A14\.87/);
  expect(link.firstElementChild).toBe(mark);
}

const landing: PublicLandingTarget = {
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
  whatsappUrl: WA,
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

function status(over: Partial<PublicRegistrationStatus> = {}): PublicRegistrationStatus {
  return {
    status: "confirmed",
    approvalMode: "auto",
    registrationNumber: "12",
    tournamentName: "Spring Open",
    eventName: null,
    schedule: { startDate: "2026-03-12", endDate: null, startTime: "09:30:00" },
    playerName: "Asha Rao",
    organization: { name: "Gambit Academy", logoUrl: null },
    venue: { name: "City Hall", address: "12 Main Street", mapsUrl: null },
    registerPath: "/register/spring-open",
    submittedAt: "2026-03-01T04:30:00.000Z",
    paymentStatus: null,
    paymentMethod: null,
    communityWhatsappUrl: WA,
    confirmation: resolveConfirmation({
      registration: { status: "confirmed", registrationNumber: "12" },
      payment: null,
      form: { approvalMode: "auto" },
    }),
    ...over,
  };
}

afterEach(cleanup);

describe("join community button", () => {
  it("carries the mark on the status confirmation card", () => {
    const { container } = render(<StatusConfirmation status={status()} token="tok" />);
    expectMarkBeforeText(container, "Join community");
  });

  it("carries the mark on the public event landing host bar", () => {
    const { container } = render(
      <RegistrationReferenceLanding
        target={landing}
        onRegister={vi.fn()}
        onShare={vi.fn()}
        onDirections={vi.fn()}
      />,
    );
    expectMarkBeforeText(container, "Join WhatsApp community");
  });

  it.each(["card", "mobile"] as const)("carries the mark on the %s community block", (variant) => {
    const { container } = render(<CommunityWhatsapp url={WA} variant={variant} />);
    expectMarkBeforeText(container, "Join WhatsApp Community");
  });

  it("still renders nothing without a saved link", () => {
    const { container } = render(<CommunityWhatsapp url={null} />);
    expect(container.querySelector("a")).toBeNull();
  });
});
