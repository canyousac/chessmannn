/**
 * Registration Center header: Quick Actions removed, the passive status pill
 * replaced by the interactive Phase selector, and secondary actions collapsed
 * into the shared ⋮ overflow menu — the same pattern as Events/Tournaments.
 *
 * Source-shape assertions, in line with the existing UI suites.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { publicRegistrationPath, tournamentRegistrationPath } from "@/lib/registration/public-link";
import { REGISTRATION_PHASES } from "@/components/registration/center/RegistrationPhaseSelect";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const center = read("src/routes/_authenticated/tournaments_.$slug.registration.tsx");
const phaseSelect = read("src/components/registration/center/RegistrationPhaseSelect.tsx");
const shareForm = read("src/components/registration/SharePublicFormButton.tsx");
const shareCard = read("src/components/tournaments/ShareCard.tsx");
const qr = read("src/components/tournaments/PublicPageQr.tsx");
const editor = read("src/components/registration/center/useRegistrationFormEditor.ts");

describe("registration center header", () => {
  it("removes the Quick Actions section entirely", () => {
    expect(
      existsSync(
        resolve(process.cwd(), "src/components/registration/center/CenterQuickActions.tsx"),
      ),
    ).toBe(false);
    expect(center).not.toContain("CenterQuickActions");
    expect(center).not.toContain("Quick actions");
    expect(center).not.toContain("Quick Actions");
  });

  it("replaces the passive status pill with the interactive phase selector", () => {
    expect(center).not.toContain("FORM_STATUS_LABELS");
    expect(center).toContain("<RegistrationPhaseSelect");
    expect(center).toContain("onStatusChange={changePhase}");
  });

  it("keeps Phase visible in the action row, never inside the overflow menu", () => {
    expect(center).toContain("<CenterBreadcrumb");
    expect(center).toContain('variant="pill"');
    expect(center).not.toMatch(/RowActions[\s\S]{0,200}RegistrationPhaseSelect/);
  });

  it("mirrors the Event phase selector pattern and stays accessible", () => {
    expect(phaseSelect).toContain('aria-label="Registration phase"');
    expect(phaseSelect).toContain("Phase:");
    expect(phaseSelect).toContain("SelectTrigger");
    expect(REGISTRATION_PHASES).toEqual(["draft", "published", "closed"]);
  });

  it("exposes the shared public-form control in the header", () => {
    expect(center).toContain("<SharePublicFormButton");
    expect(center).toContain("status={editor.status}");
  });

  it("offers QR, download, copy, open, and close or reopen actions", () => {
    expect(shareForm).toContain("PublicPageQr");
    expect(shareCard).toContain("Copy link");
    expect(shareForm).toContain("Open public form");
    expect(shareForm).toContain("Close registrations");
    expect(shareForm).toContain("Reopen registrations");
    expect(shareForm).toContain("navigator.clipboard.writeText");
    expect(qr).toContain("Download QR");
  });

  it("uses the participant-facing registration URL, not an authenticated one", () => {
    expect(center).toContain("tournamentRegistrationPath(slug)");
    expect(publicRegistrationPath("tok123")).toBe("/register/tok123");
    expect(tournamentRegistrationPath("city-open")).toBe("/t/city-open/register");
    expect(shareForm).toContain("absolutePublicUrl");
    expect(shareCard).toContain('target="_blank"');
    expect(shareForm).not.toContain("registration-center");
  });
});

describe("registration center lifecycle actions", () => {
  it("shows Publish in draft", () => {
    expect(center).toMatch(/editor\.status === "draft"[\s\S]{0,600}Publish/);
  });

  it("shows Republish but no separate Close button when published", () => {
    expect(center).toMatch(/editor\.status === "published"[\s\S]{0,900}Republish/);
    expect(center).not.toMatch(/>\s*Close\s*</);
  });

  it("keeps Republish immediately before public-form sharing", () => {
    expect(center).toMatch(/Republish[\s\S]{0,2000}<SharePublicFormButton/);
  });

  it("keeps header actions compact", () => {
    expect(center).not.toContain("min-h-11");
    expect(center).toContain('className="h-8 px-3.5 type-footnote"');
  });

  it("shows the existing supported reopen action when closed", () => {
    expect(center).toMatch(/editor\.status === "closed"[\s\S]{0,600}setFormStatus\("published"\)/);
  });

  it("never offers a phase the backend cannot reach", () => {
    expect(center).toContain('disabledPhases={["draft"]}');
    expect(phaseSelect).toContain("disabledPhases");
  });

  it("keeps save and publish separate operations", () => {
    expect(editor).toContain("saveRegistrationForm");
    expect(editor).toContain("publishRegistrationForm");
    expect(editor).toContain("closeRegistrationForm");
    expect(editor).toContain("reopenRegistrationForm");
    // publishing goes through publishForm, never through the draft save
    expect(editor).toContain("mutationFn: () => publishForm({ data: payload() })");
    expect(editor).toContain("mutationFn: () => saveForm({ data: payload() })");
  });

  it("shows Save draft only while there are unsaved changes", () => {
    expect(center).toMatch(/editor\.dirty \?[\s\S]{0,600}Save draft/);
  });

  it("changes phase through the real backend mutations, never UI-only", () => {
    expect(center).toContain('editor.setFormStatus("closed")');
    expect(center).toContain('editor.setFormStatus("published")');
    expect(center).toContain("editor.publish()");
  });
});

describe("registration center tabs", () => {
  it("keeps every operational tab", () => {
    for (const label of [
      "Payments",
      "Registrations",
      "Check-In",
      "Reports",
      "Form Builder",
      "Settings",
    ]) {
      expect(center).toContain(`"${label}"`);
    }
  });

  it("keeps the existing panels wired to their tabs", () => {
    for (const panel of [
      "RegistrationInbox",
      "PaymentVerificationInbox",
      "CheckInPanel",
      "RegistrationCenterReports",
      "RegistrationBuilderPanel",
      "RegistrationCenterSettings",
    ]) {
      expect(center).toContain(panel);
    }
  });
});
