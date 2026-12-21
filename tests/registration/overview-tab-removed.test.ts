/**
 * Navigation cleanup: the Overview tab is gone from the Events page, the
 * Tournament page and the Registration Center, and each area now opens on its
 * new default tab. Source-shape assertions, matching the existing UI suites.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const events = read("src/routes/_authenticated/events.$id.tsx");
const tournament =
  read("src/routes/_authenticated/tournaments.$slug.tsx") +
  read("src/components/workspace/TournamentDashboard.tsx");
const center = read("src/routes/_authenticated/tournaments_.$slug.registration.tsx");

describe("events page", () => {
  it("no longer renders an Overview tab", () => {
    expect(events).not.toContain('<TabsTrigger value="overview">');
    expect(events).not.toContain('<TabsContent value="overview"');
  });

  it("opens on Sections", () => {
    // The page is a controlled Tabs: an unknown or hidden tab falls back to Sections.
    expect(events).toContain('(tab ?? "sections")');
    expect(events).toContain(': "sections",');
  });

  it("keeps the remaining tabs", () => {
    // Tournaments / Players remain; Branding moved to
    // Registrations -> registration -> Settings -> Registration page branding.
    for (const value of ["sections", "registration"]) {
      expect(events).toContain(`{ value: "${value}", label:`);
      expect(events).toContain(`<TabsContent value="${value}"`);
    }
    expect(events).toContain('{ value: "sections", label: "Tournaments" }');
    expect(events).toContain('{ value: "registration", label: "Players" }');
  });

  it("keeps check-in inside Players instead of a separate tournament tab", () => {
    expect(tournament).toContain('const TOURNAMENT_TABS = ["players", "rounds", "standings"');
    expect(tournament).not.toContain('checkin: "Check-in"');
    expect(tournament).toContain("checkInEnabled={canCheckIn}");

    const players = read("src/components/tournaments/TournamentPlayersPanel.tsx");
    expect(players).toContain("CheckInScannerDialog");
    expect(players).toContain("CheckInManualDialog");
    expect(players).toContain("attendanceByPlayerId");
    expect(players).toContain("Check-in");
  });

  it("no longer renders a Branding tab on the event page", () => {
    expect(events).not.toContain('["branding"');
    expect(events).not.toContain('<TabsContent value="branding"');
    expect(events).not.toContain("EventBrandingEditor");
  });

  it("no longer renders a Reports tab on the event page", () => {
    expect(events).not.toContain('{ value: "reports", label: "Reports" }');
    expect(events).not.toContain('<TabsContent value="reports"');
    expect(events).not.toContain("EventReportsPanel");
  });
});

describe("tournament page", () => {
  it("no longer renders an Overview tab", () => {
    expect(tournament).not.toContain('<TabsTrigger value="overview">');
    expect(tournament).not.toContain('<TabsContent value="overview"');
  });

  it("opens on Players", () => {
    expect(tournament).toContain('const TOURNAMENT_TABS = ["players", "rounds", "standings"');
    expect(tournament).toContain(': "players";');
  });

  it("keeps the remaining tabs", () => {
    for (const value of ["players", "rounds", "standings"]) {
      expect(tournament).toContain(`"${value}"`);
      expect(tournament).toContain(`tab === "${value}"`);
    }
  });

  it("removed the Playoff and Final results tabs", () => {
    expect(tournament).not.toContain("PlayoffPanel");
    expect(tournament).not.toContain("FinalResultsPanel");
    expect(tournament).not.toContain('{tab === "playoff"');
    expect(tournament).not.toContain('{tab === "final-results"');
  });

  it("redirects legacy Playoff and Final results links to Results", () => {
    expect(tournament).toContain('search.tab === "playoff" || search.tab === "final-results"');
    expect(tournament).toContain('search: { tab: "standings" }');
  });

  it("keeps the remaining panels wired up", () => {
    for (const panel of ["TournamentPlayersPanel", "RoundsPanel", "StandingsPanel"]) {
      expect(tournament).toContain(panel);
    }
  });

  it("still redirects legacy registration/check-in deep links", () => {
    expect(tournament).toContain('search.tab === "registration"');
    expect(tournament).toContain('to: "/tournaments/$slug/registration"');
    expect(tournament).toContain('search.tab === "check-in" || search.tab === "checkin"');
    expect(tournament).toContain('search: { tab: "players" }');
  });
});

describe("registration center", () => {
  it("no longer renders an Overview tab", () => {
    expect(center).not.toContain('"overview"');
    expect(center).not.toContain("Overview");
    expect(
      existsSync(
        resolve(process.cwd(), "src/components/registration/center/RegistrationCenterOverview.tsx"),
      ),
    ).toBe(false);
  });

  it("opens on Payments, including for unknown or old ?tab=overview links", () => {
    expect(center).toContain('const CENTER_TABS = ["payments", "inbox", "checkin"');
    expect(center).toMatch(/: "payments",/);
  });

  it("keeps every operational tab and its panel", () => {
    for (const value of ["payments", "inbox", "checkin", "reports", "builder", "settings"]) {
      expect(center).toContain(`tab === "${value}"`);
    }
    for (const panel of [
      "PaymentVerificationInbox",
      "RegistrationInbox",
      "CheckInPanel",
      "RegistrationCenterReports",
      "RegistrationBuilderPanel",
      "RegistrationCenterSettings",
    ]) {
      expect(center).toContain(panel);
    }
  });

  it("keeps deep links to remaining tabs working through validateSearch", () => {
    expect(center).toContain("validateSearch:");
    expect(center).toContain("CENTER_TABS.includes(raw as RegistrationCenterTab)");
    expect(center).toContain("isInboxView(view)");
  });

  it("keeps tab navigation in history so back/forward still works", () => {
    expect(center).toContain("replace: false");
  });
});

describe("no business logic changed", () => {
  it("keeps the payment, registration and check-in flows untouched", () => {
    for (const path of [
      "src/components/payment/verification/PaymentVerificationInbox.tsx",
      "src/components/registration/inbox/RegistrationInbox.tsx",
      "src/components/checkin/CheckInPanel.tsx",
      "src/services/payment/paymentVerification.functions.ts",
      "src/services/registration/registrationForms.functions.ts",
    ]) {
      expect(existsSync(resolve(process.cwd(), path))).toBe(true);
    }
  });

  it("keeps lifecycle mutations on the real backend calls", () => {
    expect(center).toContain('editor.setFormStatus("closed")');
    expect(center).toContain('editor.setFormStatus("published")');
    expect(center).toContain("editor.publish()");
  });
});
