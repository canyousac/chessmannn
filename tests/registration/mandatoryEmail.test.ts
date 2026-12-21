import { describe, expect, it } from "vitest";

import { normalizeFields } from "@/lib/registration/fieldRegistry";
import { withMandatoryEmail } from "@/lib/registration/mandatoryEmail";
import { projectRegistration } from "@/lib/registration/submission";
import { getRegistrationTemplate } from "@/lib/registration/templates";
import { validateRegistrationAnswers } from "@/lib/registration/validation";
import type { RegistrationFieldDescriptor } from "@/lib/registration/fieldTypes";

// Shape of the live ₹350 form: name + phone only, no email configured.
const NAME_PHONE: RegistrationFieldDescriptor[] = [
  { key: "full_name", label: "Full name", type: "text", required: true, system: true, position: 0 },
  { key: "phone", label: "Phone", type: "phone", required: true, system: true, position: 1 },
];

const fieldsOf = (d: RegistrationFieldDescriptor[]) => normalizeFields(withMandatoryEmail(d));

describe("mandatory email", () => {
  it("adds a required Email right after the name on an existing form without one", () => {
    const fields = fieldsOf(NAME_PHONE);
    expect(fields.map((f) => f.key)).toEqual(["full_name", "email", "phone"]);
    expect(fields[1]).toMatchObject({ type: "email", required: true });
  });

  it("makes an optional saved email required", () => {
    const fields = fieldsOf([
      ...NAME_PHONE,
      { key: "email", label: "Email", type: "email", required: false, position: 2 },
    ]);
    expect(fields.find((f) => f.key === "email")?.required).toBe(true);
    expect(fields.filter((f) => f.key === "email")).toHaveLength(1);
  });

  it("new forms from the minimal template require email", () => {
    const email = getRegistrationTemplate("minimal")!.fields.find((f) => f.key === "email");
    expect(email?.required).toBe(true);
  });

  it("rejects a submission with no email", () => {
    const r = validateRegistrationAnswers(fieldsOf(NAME_PHONE), {
      full_name: "Siva",
      phone: "9876543210",
    });
    expect(r.ok).toBe(false);
  });

  it("rejects an invalid email", () => {
    const r = validateRegistrationAnswers(fieldsOf(NAME_PHONE), {
      full_name: "Siva",
      phone: "9876543210",
      email: "siva@",
    });
    expect(r.ok).toBe(false);
  });

  it("projects a valid email for persistence into registrations.email", () => {
    const r = validateRegistrationAnswers(fieldsOf(NAME_PHONE), {
      full_name: "Siva",
      phone: "9876543210",
      email: "Siva@Example.com",
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(projectRegistration(r.answers).email).toBe("siva@example.com");
  });
});

describe("mandatory email on previously saved forms", () => {
  it("shows Email as required in the organizer builder for a saved form without it", async () => {
    const { bundleToBuilderFields } =
      await import("@/services/registration/registrationForms.functions");
    const rows = NAME_PHONE.map((d) => ({
      field_key: d.key,
      label: d.label,
      field_type: d.type,
      is_required: d.required,
      is_system: true,
      help_text: null,
      position: d.position,
      config: {},
    }));
    const fields = bundleToBuilderFields(rows as never);
    expect(fields.map((f) => f.key)).toEqual(["full_name", "email", "phone"]);
    expect(fields.find((f) => f.key === "email")?.required).toBe(true);
  });

  it("is idempotent when applied by both server and page", () => {
    const once = withMandatoryEmail(NAME_PHONE);
    expect(withMandatoryEmail(once).filter((f) => f.key === "email")).toHaveLength(1);
  });

  it("forces a hidden saved email back to visible and required", () => {
    const fields = fieldsOf([
      ...NAME_PHONE,
      {
        key: "email",
        label: "Email",
        type: "email",
        required: false,
        position: 2,
        config: { hidden: true },
      },
    ]);
    const email = fields.find((f) => f.key === "email")!;
    expect(email.required).toBe(true);
    expect(email.config.hidden).toBeUndefined();
  });
});
