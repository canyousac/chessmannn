// @vitest-environment jsdom
// Mobile public status screen — renders real payload values, not demo values.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MobileStatus } from "@/components/registration/public/mobile/MobileStatus";
import { resolveConfirmation } from "@/lib/registration/confirmation";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

function payload(over: Partial<PublicRegistrationStatus> = {}): PublicRegistrationStatus {
  return {
    status: "pending",
    approvalMode: "manual",
    registrationNumber: null,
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
    communityWhatsappUrl: null,
    confirmation: resolveConfirmation({
      registration: { status: "pending", registrationNumber: null },
      payment: null,
      form: { approvalMode: "manual" },
    }),
    ...over,
  };
}

describe("MobileStatus", () => {
  afterEach(() => cleanup());

  it("shows real tournament, progress and pending registration number", () => {
    const status = payload();
    render(<MobileStatus status={status} onRefresh={() => {}} />);

    expect(screen.getByText("Registration status")).toBeTruthy();
    expect(screen.getByText(`${Math.round(status.confirmation.readinessScore)}%`)).toBeTruthy();
    expect(screen.getByText("Not issued yet")).toBeTruthy();
    expect(screen.getByText("Not required")).toBeTruthy();
    expect(screen.getByText("Tournament")).toBeTruthy();
    expect(
      screen.getByText(
        "Keep this link — it is the only way to check your status. Contact the organizer if anything looks wrong.",
      ),
    ).toBeTruthy();
  });

  it("works for an event registration with zero tournaments", () => {
    render(
      <MobileStatus
        status={payload({ tournamentName: null, eventName: "Summer Festival", schedule: null })}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByText("Event")).toBeTruthy();
    expect(screen.queryByText("Tournament")).toBeNull();
  });

  it("refreshes from the backend when the refresh action is used", async () => {
    const onRefresh = vi.fn();
    render(<MobileStatus status={payload()} onRefresh={onRefresh} />);
    screen.getByRole("button", { name: "Refresh registration status" }).click();
    expect(onRefresh).toHaveBeenCalled();
  });

  it("offers the real fee as a pay action when a paid registration was skipped", () => {
    const status = payload({
      confirmation: resolveConfirmation({
        registration: { status: "pending", registrationNumber: null },
        payment: null,
        form: { approvalMode: "manual" },
        feeRequired: true,
      }),
    });
    render(
      <MobileStatus
        status={status}
        onRefresh={() => {}}
        payAction={{ formattedAmount: "₹300", href: "/register/spring-open?r=tok&step=payment" }}
      />,
    );
    expect(screen.getByText("Payment of ₹300 is still required")).toBeTruthy();
    expect(screen.getByText("PAYMENT REQUIRED")).toBeTruthy();
    expect(screen.queryByText("Not required for this tournament")).toBeNull();
    const pay = screen.getByRole("link", { name: "Complete payment" });
    expect(pay.getAttribute("href")).toBe("/register/spring-open?r=tok&step=payment");
    expect(screen.getByText("Payment required")).toBeTruthy();
  });

  it("hides the WhatsApp block when the organizer saved no link", () => {
    render(<MobileStatus status={payload()} onRefresh={() => {}} />);
    expect(screen.queryByText("Community WhatsApp")).toBeNull();
  });
});
