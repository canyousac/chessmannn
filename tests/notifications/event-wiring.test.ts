// Phase 5.2 — notification event wiring tests.
//
// The workflows publish through the shared publisher helpers. These tests use
// an isolated service (never the singleton) and assert the four lifecycle
// events land in the delivery log, are skipped with no providers registered,
// are not duplicated, and never throw back into the caller.

import { describe, expect, it } from "vitest";

import {
  InMemoryDeliveryLog,
  createNotificationService,
  publishNotificationSafely,
  publishPaymentApproved,
  publishPaymentRejected,
  publishRegistrationConfirmed,
  publishRegistrationSubmitted,
} from "@/lib/notifications";

function harness() {
  const log = new InMemoryDeliveryLog();
  const service = createNotificationService({ log });
  return { log, service, options: { service } };
}

const ORG = "11111111-1111-4111-8111-111111111111";
const TOURNAMENT = "22222222-2222-4222-8222-222222222222";
const REGISTRATION = "33333333-3333-4333-8333-333333333333";
const PAYMENT = "44444444-4444-4444-8444-444444444444";

describe("registration.submitted wiring", () => {
  it("publishes the submission payload", async () => {
    const { log, options } = harness();

    const result = await publishRegistrationSubmitted(
      {
        organizationId: ORG,
        tournamentId: TOURNAMENT,
        registrationId: REGISTRATION,
        registrationNumber: null,
        fullName: "Anand V",
        email: "anand@example.com",
        phone: "+919876543210",
        submittedAt: "2026-08-01T10:00:00.000Z",
      },
      options,
    );

    expect(result?.duplicate).toBe(false);
    expect(log.events).toHaveLength(1);
    expect(log.events[0]?.eventName).toBe("registration.submitted");
    expect(log.events[0]?.payload).toMatchObject({
      organization_id: ORG,
      tournament_id: TOURNAMENT,
      registration_id: REGISTRATION,
      full_name: "Anand V",
      email: "anand@example.com",
      phone: "+919876543210",
      submitted_at: "2026-08-01T10:00:00.000Z",
    });
  });

  it("is not published twice for the same registration", async () => {
    const { log, options } = harness();
    const event = {
      organizationId: ORG,
      registrationId: REGISTRATION,
      fullName: "Anand V",
      submittedAt: "2026-08-01T10:00:00.000Z",
    };

    await publishRegistrationSubmitted(event, options);
    const second = await publishRegistrationSubmitted(event, options);

    expect(second?.duplicate).toBe(true);
    expect(log.events).toHaveLength(1);
  });
});

describe("payment decision wiring", () => {
  it("publishes payment.approved", async () => {
    const { log, options } = harness();

    await publishPaymentApproved(
      {
        organizationId: ORG,
        tournamentId: TOURNAMENT,
        registrationId: REGISTRATION,
        paymentId: PAYMENT,
        amount: "500.00",
        currency: "INR",
        verifiedAt: "2026-08-02T08:00:00.000Z",
      },
      options,
    );

    expect(log.events[0]?.eventName).toBe("payment.approved");
    expect(log.events[0]?.payload).toMatchObject({
      payment_id: PAYMENT,
      registration_id: REGISTRATION,
      amount: "500.00",
      verified_at: "2026-08-02T08:00:00.000Z",
    });
  });

  it("publishes payment.rejected with the organizer reason", async () => {
    const { log, options } = harness();

    await publishPaymentRejected(
      {
        organizationId: ORG,
        tournamentId: TOURNAMENT,
        registrationId: REGISTRATION,
        paymentId: PAYMENT,
        reason: "Proof unreadable",
        rejectedAt: "2026-08-02T09:00:00.000Z",
      },
      options,
    );

    expect(log.events[0]?.eventName).toBe("payment.rejected");
    expect(log.events[0]?.payload).toMatchObject({
      reason: "Proof unreadable",
      rejected_at: "2026-08-02T09:00:00.000Z",
    });
  });
});

describe("registration.confirmed wiring", () => {
  it("publishes the confirmation payload", async () => {
    const { log, options } = harness();

    await publishRegistrationConfirmed(
      {
        organizationId: ORG,
        tournamentId: TOURNAMENT,
        registrationId: REGISTRATION,
        registrationNumber: "REG-000123",
        confirmedAt: "2026-08-02T08:00:01.000Z",
      },
      options,
    );

    expect(log.events[0]?.eventName).toBe("registration.confirmed");
    expect(log.events[0]?.payload).toMatchObject({
      registration_number: "REG-000123",
      confirmed_at: "2026-08-02T08:00:01.000Z",
    });
  });

  it("publishes once when payment approval and explicit confirmation both run", async () => {
    const { log, options } = harness();
    const event = {
      organizationId: ORG,
      registrationId: REGISTRATION,
      registrationNumber: "REG-000123",
      confirmedAt: "2026-08-02T08:00:01.000Z",
    };

    await publishRegistrationConfirmed(event, options);
    const second = await publishRegistrationConfirmed(
      { ...event, confirmedAt: "2026-08-02T08:05:00.000Z" },
      options,
    );

    expect(second?.duplicate).toBe(true);
    expect(log.events).toHaveLength(1);
  });
});

describe("delivery behaviour with zero providers", () => {
  it("records every delivery as skipped / no_channel", async () => {
    const { log, options } = harness();

    await publishPaymentApproved(
      {
        organizationId: ORG,
        registrationId: REGISTRATION,
        paymentId: PAYMENT,
        verifiedAt: "2026-08-02T08:00:00.000Z",
      },
      options,
    );

    expect(log.deliveries.length).toBeGreaterThan(0);
    for (const delivery of log.deliveries) {
      expect(delivery.status).toBe("skipped");
      expect(delivery.error?.code).toBe("no_channel");
    }
  });
});

describe("best-effort guarantee", () => {
  it("never throws when the notification layer rejects the event", async () => {
    const errors: unknown[] = [];
    const { log, service } = harness();

    // No organization scope: the service rejects it. The caller must not see it.
    const result = await publishRegistrationSubmitted(
      {
        organizationId: "",
        registrationId: REGISTRATION,
        fullName: "Anand V",
        submittedAt: "2026-08-01T10:00:00.000Z",
      },
      { service, onError: (error) => errors.push(error) },
    );

    expect(result).toBeNull();
    expect(errors).toHaveLength(1);
    expect(log.events).toHaveLength(0);
  });

  it("swallows a failing delivery log", async () => {
    const errors: unknown[] = [];
    const service = createNotificationService({
      log: {
        recordEvent: () => Promise.reject(new Error("log offline")),
        recordDelivery: () => Promise.resolve(),
        hasEvent: () => Promise.resolve(false),
      },
    });

    const result = await publishNotificationSafely(
      {
        name: "results.published",
        scope: { organizationId: ORG },
        recipients: [{ id: REGISTRATION, kind: "player" }],
        payload: {},
      },
      { service, onError: (error) => errors.push(error) },
    );

    expect(result).toBeNull();
    expect(errors).toHaveLength(1);
  });
});
