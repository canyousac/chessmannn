// Phase 5.4 — every WhatsApp template parameter must be present in the payload.
//
// Guards the audit outcome: the publishers must emit the keys the template
// mapper reads, so no Meta variable renders as the empty placeholder.

import { describe, expect, it } from "vitest";

import {
  InMemoryDeliveryLog,
  createNotificationService,
  publishPaymentApproved,
  publishPaymentRejected,
  publishRegistrationConfirmed,
  publishRegistrationSubmitted,
} from "@/lib/notifications";
import {
  templateNameForEvent,
  templateParametersFor,
} from "@/lib/notifications/whatsapp/templates";

function harness() {
  const log = new InMemoryDeliveryLog();
  return { log, options: { service: createNotificationService({ log }) } };
}

const ORG = "11111111-1111-4111-8111-111111111111";
const TOURNAMENT = "22222222-2222-4222-8222-222222222222";
const REGISTRATION = "33333333-3333-4333-8333-333333333333";
const PAYMENT = "44444444-4444-4444-8444-444444444444";

const context = {
  organizationId: ORG,
  organizationName: "Chennai Chess Academy",
  tournamentId: TOURNAMENT,
  tournamentName: "Summer Rapid Open 2026",
  registrationId: REGISTRATION,
  registrationNumber: "SRO-0042",
  fullName: "Anjali R",
  email: "anjali@example.com",
  phone: "+919876543210",
  trackingUrl: "https://blitzzing.example/status/tok_abcdefghijklmnop",
};

function parametersOf(eventName: string, payload: Record<string, unknown>) {
  const template = templateNameForEvent(eventName);
  expect(template).not.toBeNull();
  return templateParametersFor(template!, payload).map((parameter) => parameter.text);
}

describe("registration.submitted payload", () => {
  it("fills {{1}} name, {{2}} tournament and {{3}} tracking URL", async () => {
    const { log, options } = harness();
    await publishRegistrationSubmitted(
      { ...context, submittedAt: "2026-08-06T10:00:00.000Z" },
      options,
    );

    const payload = log.events[0]!.payload as Record<string, unknown>;
    expect(payload["player_name"]).toBe("Anjali R");
    expect(payload["tournament_name"]).toBe("Summer Rapid Open 2026");
    expect(payload["organization_name"]).toBe("Chennai Chess Academy");
    expect(payload["registration_number"]).toBe("SRO-0042");
    expect(payload["tracking_url"]).toBe(context.trackingUrl);

    expect(parametersOf("registration.submitted", payload)).toEqual([
      "Anjali R",
      "Summer Rapid Open 2026",
      context.trackingUrl,
    ]);
  });
});

describe("registration.confirmed payload", () => {
  it("supplies every template parameter", async () => {
    const { log, options } = harness();
    await publishRegistrationConfirmed(
      { ...context, confirmedAt: "2026-08-06T11:00:00.000Z" },
      options,
    );
    const payload = log.events[0]!.payload as Record<string, unknown>;
    for (const value of parametersOf("registration.confirmed", payload)) {
      expect(value).not.toBe("-");
    }
  });
});

describe("payment decision payloads", () => {
  it("supplies tournament, registration number and tracking URL on approval", async () => {
    const { log, options } = harness();
    await publishPaymentApproved(
      {
        ...context,
        paymentId: PAYMENT,
        amount: "500.00",
        currency: "INR",
        verifiedAt: "2026-08-06T12:00:00.000Z",
      },
      options,
    );
    const payload = log.events[0]!.payload as Record<string, unknown>;
    expect(parametersOf("payment.approved", payload)).toEqual([
      "Anjali R",
      "Summer Rapid Open 2026",
      "SRO-0042",
      context.trackingUrl,
    ]);
  });

  it("supplies the rejection reason", async () => {
    const { log, options } = harness();
    await publishPaymentRejected(
      {
        ...context,
        paymentId: PAYMENT,
        reason: "Proof unreadable",
        rejectedAt: "2026-08-06T12:30:00.000Z",
      },
      options,
    );
    const payload = log.events[0]!.payload as Record<string, unknown>;
    expect(parametersOf("payment.rejected", payload)).toEqual([
      "Anjali R",
      "Summer Rapid Open 2026",
      "Proof unreadable",
      context.trackingUrl,
    ]);
  });
});
