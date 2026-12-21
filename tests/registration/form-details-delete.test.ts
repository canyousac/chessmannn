import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const layout = readFileSync("src/routes/_authenticated/registrations.$formId.tsx", "utf8");
const details = readFileSync("src/routes/_authenticated/registrations.$formId.fee.tsx", "utf8");
const settings = readFileSync(
  "src/routes/_authenticated/registrations.$formId.details.tsx",
  "utf8",
);

describe("registration Form details deletion placement", () => {
  it("renames the tab without changing its existing URL", () => {
    expect(layout).toContain('label: "Form details", to: "/registrations/$formId/fee"');
    expect(layout).not.toContain("Entry fee & rules");
  });

  it("removes deletion from both headers but retains the existing confirmation and mutation", () => {
    expect(layout).not.toContain("Delete registration");
    expect(layout).toContain("RegistrationPermanentDeleteDialog");
    expect(layout).toContain("removeForm({ data: { form_id: formId, confirmation } })");
    expect(layout.match(/onDelete=\{\(\) => setDeleteOpen\(true\)\}/g)).toHaveLength(2);
    expect(layout).toContain("current.feeSave.save()");
    expect(layout).toContain("latest.save()");
  });

  it("puts the delete action after registration rules and reuses the shared handler", () => {
    expect(details.indexOf('aria-labelledby="registration-delete-title"')).toBeGreaterThan(
      details.indexOf("<RegistrationSettingsPanel"),
    );
    expect(details).toContain("onClick={editor.onDelete}");
    expect(details).toContain("disabled={editor.deleteBusy}");
    expect(details).toContain("EventFormPaymentSettingsPanel");
    expect(details).toContain("TournamentPaymentSettingsPanel");
    expect(settings).toContain('editor.setFormStatus("closed")');
    expect(settings).toContain('editor.setFormStatus("published")');
  });
});
