// Phase 2.3 — templates are pure data and must compile through the engine.
import { describe, expect, it } from "vitest";

import { compileBuilderForm, validateBuilderForm } from "@/lib/registration/builder";
import {
  applyTemplate,
  getRegistrationTemplate,
  REGISTRATION_TEMPLATES,
} from "@/lib/registration/templates";

describe("registration templates", () => {
  it("exposes the Phase 2.3 templates plus the paid open template", () => {
    expect(REGISTRATION_TEMPLATES.map((template) => template.id)).toEqual([
      "minimal",
      "school",
      "fide_open",
      "paid_open",
    ]);
  });

  it("carries a payment hint only on the paid template", () => {
    const paid = getRegistrationTemplate("paid_open");
    expect(paid?.settings.approvalMode).toBe("on_payment");
    expect(paid?.settings.payment).toEqual({ entryFee: 500, currency: "INR", provider: "qr_upi" });
    for (const template of REGISTRATION_TEMPLATES) {
      if (template.id === "paid_open") continue;
      expect(template.settings.payment).toBeUndefined();
      expect(template.settings.approvalMode).not.toBe("on_payment");
    }
  });

  it("resolves by id and returns null for unknown ids", () => {
    expect(getRegistrationTemplate("minimal")?.name).toBeTruthy();
    expect(getRegistrationTemplate("nope")).toBeNull();
  });

  it.each(REGISTRATION_TEMPLATES.map((template) => template.id))(
    "%s produces a publishable form",
    (id) => {
      const fields = applyTemplate(id);
      expect(fields.length).toBeGreaterThan(0);
      const validation = validateBuilderForm(fields);
      expect(validation.issues).toEqual([]);
      expect(validation.ok).toBe(true);
      expect(compileBuilderForm(fields).schema).not.toBeNull();
    },
  );

  it("returns fresh field objects on every application", () => {
    const first = applyTemplate("minimal");
    const second = applyTemplate("minimal");
    expect(first).not.toBe(second);
    expect(first[0]).not.toBe(second[0]);
    expect(first.map((f) => f.key)).toEqual(second.map((f) => f.key));
  });

  it("returns no fields for an unknown template id", () => {
    expect(applyTemplate("nope")).toEqual([]);
  });
});
