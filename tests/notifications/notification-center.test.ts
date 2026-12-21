// Phase 5.7 — notification center template catalogue.

import { describe, expect, it } from "vitest";

import {
  notificationEventLabel,
  notificationTemplateCatalog,
} from "@/lib/notifications/center/templateCatalog";

describe("notification center template catalogue", () => {
  const catalog = notificationTemplateCatalog();

  it("exposes an active template for every WhatsApp event", () => {
    const whatsapp = catalog.filter((item) => item.channel === "whatsapp");
    expect(whatsapp.length).toBeGreaterThan(0);
    expect(whatsapp.every((item) => item.status === "active")).toBe(true);
    expect(whatsapp.every((item) => item.preview.length > 0)).toBe(true);
  });

  it("renders in-app previews with sample data interpolated", () => {
    const submitted = catalog.find((item) => item.id === "in_app:registration.submitted");
    expect(submitted).toBeDefined();
    expect(submitted?.title).toBeTruthy();
    expect(`${submitted?.title} ${submitted?.preview}`).toContain("Ananya Rao");
  });

  it("labels known events in human form", () => {
    expect(notificationEventLabel("payment.approved")).toBe("Payment approved");
    expect(notificationEventLabel("unknown.event")).toBe("unknown.event");
  });
});
