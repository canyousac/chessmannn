import { describe, expect, it } from "vitest";
import { resolveInAppContent } from "@/lib/notifications/inApp/presentation";
import type { NotificationEvent } from "@/lib/notifications/events";

function event(name: string, payload: Record<string, unknown>): NotificationEvent {
  return {
    name,
    scope: { organizationId: "org" },
    recipients: [],
    idempotencyKey: `${name}:reg-1`,
    occurredAt: new Date().toISOString(),
    payload,
  } as unknown as NotificationEvent;
}

describe("organizer in-app notifications for a reviewed registration", () => {
  it("skips Registration confirmed when the organizer approved it", () => {
    expect(
      resolveInAppContent(event("registration.confirmed", { confirmed_by: "organizer" })),
    ).toBeNull();
  });

  it("keeps Registration confirmed for automatic confirmations", () => {
    expect(
      resolveInAppContent(event("registration.confirmed", { confirmed_by: "system" }))?.title,
    ).toBe("Registration confirmed");
  });

  it("keeps Registration submitted and Payment approved", () => {
    expect(resolveInAppContent(event("registration.submitted", {}))?.title).toBe(
      "Registration submitted",
    );
    expect(resolveInAppContent(event("payment.approved", {}))?.title).toBe("Payment approved");
  });
});
