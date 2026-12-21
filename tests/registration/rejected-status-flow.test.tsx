// @vitest-environment jsdom
// Regression: an organizer rejection must move the registrant off
// /register/:token and onto the permanent /status/:token page, rendered as a
// deliberate "Registration Rejected" final state.

import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
}));

import { RegistrationRejectedCard } from "@/components/registration/public/RegistrationRejectedCard";
import { resolvePublicRegistrationOutcome } from "@/lib/registration";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";
import { resolveConfirmation } from "@/lib/registration/confirmation";
import type { PaymentStatus } from "@/lib/payment/types";
import type { RegistrationStatus } from "@/services/registration/registration.types";

afterEach(() => cleanup());

function status(
  registrationStatus: RegistrationStatus,
  paymentStatus: PaymentStatus | null,
  registrationNumber: string | null = null,
): PublicRegistrationStatus {
  return {
    status: registrationStatus,
    registrationNumber,
    tournamentName: "Spring Open",
    playerName: "Asha Rao",
    organization: { name: "City Chess Club", logoUrl: null },
    venue: null,
    submittedAt: "2026-08-20T09:30:00.000Z",
    paymentStatus,
    paymentMethod: "upi_qr",
    confirmation: resolveConfirmation({
      registration: { status: registrationStatus, registrationNumber },
      payment: paymentStatus ? { status: paymentStatus, hasProof: true } : null,
      form: { approvalMode: "on_payment" },
    }),
  } as PublicRegistrationStatus;
}

function outcomeOf(value: PublicRegistrationStatus) {
  return resolvePublicRegistrationOutcome({
    registrationStatus: value.status,
    paymentStatus: value.paymentStatus,
    confirmationState: value.confirmation.state,
    registrationNumber: value.registrationNumber,
  });
}

describe("public registration outcome derivation", () => {
  it("treats a rejected payment on a pending registration as rejected", () => {
    expect(outcomeOf(status("pending", "rejected"))).toBe("rejected");
  });

  it("treats a rejected registration row as rejected", () => {
    expect(outcomeOf(status("rejected", null))).toBe("rejected");
  });

  it("keeps a pending payment pending", () => {
    expect(outcomeOf(status("pending", "pending_verification"))).toBe("pending");
    expect(outcomeOf(status("pending", "submitted"))).toBe("pending");
  });

  it("keeps a re-upload request (payment back to submitted) on the register flow", () => {
    expect(outcomeOf(status("pending", "submitted"))).toBe("pending");
  });

  it("keeps an approved registration confirmed", () => {
    expect(outcomeOf(status("approved", "approved", "REG-0001"))).toBe("confirmed");
    expect(outcomeOf(status("checked_in", "approved", "REG-0001"))).toBe("confirmed");
  });

  it("never presents a confirmed registration as rejected", () => {
    expect(outcomeOf(status("approved", "rejected", "REG-0002"))).toBe("confirmed");
  });

  it("is stable across repeated evaluation, so no redirect loop can form", () => {
    const value = status("pending", "rejected");
    expect(outcomeOf(value)).toBe("rejected");
    expect(outcomeOf(value)).toBe("rejected");
  });
});

describe("RegistrationRejectedCard", () => {
  it("renders the rejected state with the public-safe details", () => {
    render(
      <RegistrationRejectedCard
        status={status("pending", "rejected")}
        organizerName="City Chess Club"
        note="The screenshot did not match the amount."
      />,
    );
    expect(screen.getByText("Registration Rejected")).toBeTruthy();
    expect(screen.getByText("Your registration could not be confirmed.")).toBeTruthy();
    expect(screen.getAllByText("Payment rejected").length).toBeGreaterThan(0);
    expect(screen.getByText("Asha Rao")).toBeTruthy();
    expect(screen.getAllByText("Spring Open").length).toBeGreaterThan(0);
    expect(screen.getByText("The screenshot did not match the amount.")).toBeTruthy();
    expect(screen.queryByText("Registration Confirmed")).toBeNull();
    expect(screen.queryByText("Confirmed")).toBeNull();
    expect(screen.queryByText("Verified")).toBeNull();
  });

  it("renders without an organizer note when none is exposed publicly", () => {
    render(<RegistrationRejectedCard status={status("rejected", null)} />);
    expect(screen.getByText("Registration Rejected")).toBeTruthy();
    expect(screen.queryByText("Reason from the organizer")).toBeNull();
  });

  it("shows the future-tournament message instead of the venue for rejected registrations", () => {
    const rejected = {
      ...status("pending", "rejected"),
      venue: { name: "City Arena", address: "Main Road", mapsUrl: "https://maps.example.com" },
    } as PublicRegistrationStatus;
    render(<RegistrationRejectedCard status={rejected} />);
    expect(screen.getByText("We look forward to seeing you at another tournament.")).toBeTruthy();
    expect(screen.queryByText("City Arena")).toBeNull();
    expect(screen.queryByText("Main Road")).toBeNull();
  });
});

describe("route wiring", () => {
  const registerRoute = readFileSync(
    "src/components/registration/public/PublicRegistrationFlow.tsx",
    "utf8",
  );
  const statusRoute = readFileSync("src/routes/status.$token.tsx", "utf8");
  const statusPageLoader = readFileSync(
    "src/services/registration/publicStatusPage.loader.ts",
    "utf8",
  );

  it("register route redirects decided registrations to the single status route", () => {
    expect(registerRoute).toContain("resolvePublicRegistrationOutcome");
    expect(registerRoute).toContain('to: "/status/$token"');
    // One-shot guard + replace: no history ping-pong.
    expect(registerRoute).toContain("redirected.current");
    expect(registerRoute).toContain("replace: true");
  });

  it("register route derives rejection from the live server status, not localStorage", () => {
    const effect = registerRoute.slice(registerRoute.indexOf("const outcome ="));
    expect(effect.slice(0, 400)).not.toContain("loadRegistrationResume");
  });

  it("status route renders the rejected card from the server loader payload", () => {
    expect(statusRoute).toContain("RegistrationRejectedCard");
    expect(statusRoute).toContain("resolvePublicRegistrationOutcome");
    expect(statusRoute).toContain("loadPublicStatusPageData(params.token)");
    expect(statusRoute).toContain("staleTime: 0");
    expect(statusRoute).toContain("pendingComponent: StatusPageLoading");
    expect(statusRoute).toContain('aria-label="Loading registration status"');
    expect(statusRoute).toContain("loaderData.paymentContext");
    expect(statusRoute).not.toContain("publicPaymentQueryOptions");
    expect(statusPageLoader).toContain("getPublicRegistrationStatus");
    expect(statusPageLoader).toContain("getPublicPaymentContext");
  });
});
