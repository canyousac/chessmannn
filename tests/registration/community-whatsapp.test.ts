// Optional Community WhatsApp link: validation and single-source persistence.

import { describe, expect, it } from "vitest";

import { parseEventDetails, sanitizeWhatsappUrl } from "@/lib/events/event-details";
import { parseBranding } from "@/lib/events/registration-branding";
import { brandingDocumentSchema } from "@/services/registration/brandingSchema";

describe("community whatsapp link", () => {
  it("accepts real WhatsApp group, community and chat links", () => {
    expect(sanitizeWhatsappUrl("https://chat.whatsapp.com/AbCdEf123")).toBe(
      "https://chat.whatsapp.com/AbCdEf123",
    );
    expect(sanitizeWhatsappUrl("https://wa.me/919876543210")).toBe("https://wa.me/919876543210");
    expect(sanitizeWhatsappUrl("https://api.whatsapp.com/send?phone=919876543210")).toBeTruthy();
  });

  it("rejects empty, non-URL and non-http values", () => {
    expect(sanitizeWhatsappUrl("")).toBeNull();
    expect(sanitizeWhatsappUrl("   ")).toBeNull();
    expect(sanitizeWhatsappUrl("join my group")).toBeNull();
    expect(sanitizeWhatsappUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeWhatsappUrl("https://evil.example.com/chat")).toBeNull();
  });

  const base = {
    start_time: "",
    duration: "",
    age_limit: "",
    languages: "",
    location: "",
    location_details: "",
    about_long: "",
  };

  it("round trips through the single branding document", () => {
    const document = { details: { ...base, whatsapp_url: "https://chat.whatsapp.com/XYZ" } };
    expect(brandingDocumentSchema.shape.details.safeParse(document.details).success).toBe(true);
    expect(parseBranding(document).details.whatsapp_url).toBe("https://chat.whatsapp.com/XYZ");
    expect(parseEventDetails({}).whatsapp_url).toBe("");
  });

  it("keeps an invalid link out of the saved document", () => {
    expect(
      brandingDocumentSchema.shape.details.safeParse({ ...base, whatsapp_url: "not a url" })
        .success,
    ).toBe(false);
  });
});
