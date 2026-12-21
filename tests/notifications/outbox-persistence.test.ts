// Phase 5.3 — notification outbox persistence tests.
//
// These exercise the real SupabaseNotificationDeliveryLog against an in-process
// stand-in for the outbox RPCs (same signatures, same idempotency semantics as
// the SQL functions). Business workflows, publishers and NotificationService
// are untouched: everything below goes through the public publish() API.

import { beforeEach, describe, expect, it } from "vitest";

import {
  SupabaseNotificationDeliveryLog,
  createNotificationService,
  createSupabaseNotificationService,
  publishPaymentApproved,
  publishRegistrationSubmitted,
  type NotificationRpcClient,
} from "@/lib/notifications";

interface EventRow {
  event_id: string;
  event_name: string;
  organization_id: string;
  tournament_id: string | null;
  payload: Record<string, unknown>;
  priority: string;
  recipient_ids: string[];
  channels: string[];
  idempotency_key: string | null;
  occurred_at: string;
}

interface DeliveryRow {
  delivery_id: string;
  event_id: string;
  recipient: string;
  channel: string;
  status: string;
  attempt_count: number;
  error_message: string | null;
  provider_message_id: string | null;
}

/** Durable store that survives "restarts" of the log/service objects. */
class FakeOutbox implements NotificationRpcClient {
  readonly events: EventRow[] = [];
  readonly deliveries: DeliveryRow[] = [];
  failNext = false;

  async rpc(fn: string, params: Record<string, unknown>) {
    if (this.failNext) {
      this.failNext = false;
      return { data: null, error: { message: `${fn} unavailable` } };
    }

    if (fn === "notification_outbox_has_event") {
      const key = params["_idempotency_key"] as string;
      return { data: this.events.some((e) => e.idempotency_key === key), error: null };
    }

    if (fn === "notification_outbox_record_event") {
      const key = (params["_idempotency_key"] as string | null) ?? null;
      const existing = key ? this.events.find((e) => e.idempotency_key === key) : undefined;
      if (existing) {
        return { data: { event_id: existing.event_id, inserted: false }, error: null };
      }
      const row: EventRow = {
        event_id: params["_event_id"] as string,
        event_name: params["_event_name"] as string,
        organization_id: params["_organization_id"] as string,
        tournament_id: (params["_tournament_id"] as string | null) ?? null,
        payload: (params["_payload"] as Record<string, unknown>) ?? {},
        priority: (params["_priority"] as string) ?? "normal",
        recipient_ids: (params["_recipient_ids"] as string[]) ?? [],
        channels: (params["_channels"] as string[]) ?? [],
        idempotency_key: key,
        occurred_at: params["_occurred_at"] as string,
      };
      this.events.push(row);
      return { data: { event_id: row.event_id, inserted: true }, error: null };
    }

    if (fn === "notification_outbox_record_delivery") {
      const row: DeliveryRow = {
        delivery_id: params["_delivery_id"] as string,
        event_id: params["_event_id"] as string,
        recipient: params["_recipient"] as string,
        channel: params["_channel"] as string,
        status: params["_status"] as string,
        attempt_count: (params["_attempt_count"] as number) ?? 0,
        error_message: (params["_error_message"] as string | null) ?? null,
        provider_message_id: (params["_provider_message_id"] as string | null) ?? null,
      };
      const index = this.deliveries.findIndex((d) => d.delivery_id === row.delivery_id);
      if (index >= 0) this.deliveries[index] = row;
      else this.deliveries.push(row);
      return { data: row.delivery_id, error: null };
    }

    return { data: null, error: { message: `unknown function ${fn}` } };
  }
}

const ORG = "11111111-1111-4111-8111-111111111111";
const TOURNAMENT = "22222222-2222-4222-8222-222222222222";
const REGISTRATION = "33333333-3333-4333-8333-333333333333";
const PAYMENT = "44444444-4444-4444-8444-444444444444";

const submission = {
  organizationId: ORG,
  tournamentId: TOURNAMENT,
  registrationId: REGISTRATION,
  registrationNumber: null,
  fullName: "Anand V",
  email: "anand@example.com",
  phone: "+919876543210",
  submittedAt: "2026-08-01T10:00:00.000Z",
};

let outbox: FakeOutbox;

beforeEach(() => {
  outbox = new FakeOutbox();
});

describe("persistent notification logging", () => {
  it("writes the event row through the outbox", async () => {
    const service = createSupabaseNotificationService(outbox);

    const result = await publishRegistrationSubmitted(submission, { service });

    expect(result?.duplicate).toBe(false);
    expect(outbox.events).toHaveLength(1);
    expect(outbox.events[0]).toMatchObject({
      event_name: "registration.submitted",
      organization_id: ORG,
      tournament_id: TOURNAMENT,
      priority: "normal",
    });
    expect(outbox.events[0]?.idempotency_key).toBeTruthy();
    expect(outbox.events[0]?.payload).toMatchObject({ registration_id: REGISTRATION });
  });

  it("creates one delivery row per recipient and channel", async () => {
    const service = createSupabaseNotificationService(outbox);

    const result = await publishRegistrationSubmitted(submission, { service });

    expect(outbox.deliveries).toHaveLength(result?.deliveries.length ?? 0);
    expect(outbox.deliveries.length).toBeGreaterThan(0);
    for (const delivery of outbox.deliveries) {
      expect(delivery.event_id).toBe(outbox.events[0]?.event_id);
      expect(delivery.recipient).toBeTruthy();
      expect(delivery.channel).toBeTruthy();
    }
  });

  it("persists skipped / no_channel decisions", async () => {
    const service = createSupabaseNotificationService(outbox);

    const result = await publishRegistrationSubmitted(submission, { service });

    expect(result?.noRoute).toBe(true);
    expect(outbox.deliveries.every((d) => d.status === "skipped")).toBe(true);
    expect(outbox.deliveries.every((d) => d.error_message?.startsWith("no_channel"))).toBe(true);
  });

  it("persists payment decision events too", async () => {
    const service = createSupabaseNotificationService(outbox);

    await publishPaymentApproved(
      {
        organizationId: ORG,
        tournamentId: TOURNAMENT,
        registrationId: REGISTRATION,
        paymentId: PAYMENT,
        fullName: "Anand V",
        decidedAt: "2026-08-01T11:00:00.000Z",
      },
      { service },
    );

    expect(outbox.events).toHaveLength(1);
    expect(outbox.events[0]?.event_name).toBe("payment.approved");
    expect(outbox.deliveries.length).toBeGreaterThan(0);
  });
});

describe("durable idempotency", () => {
  it("suppresses a duplicate publish", async () => {
    const service = createSupabaseNotificationService(outbox);

    await publishRegistrationSubmitted(submission, { service });
    const second = await publishRegistrationSubmitted(submission, { service });

    expect(second?.duplicate).toBe(true);
    expect(outbox.events).toHaveLength(1);
  });

  it("survives a restart of the service and log (repository resilience)", async () => {
    const first = createSupabaseNotificationService(outbox);
    await publishRegistrationSubmitted(submission, { service: first });

    // Simulate a new process: brand new service + brand new log, same storage.
    const restarted = createNotificationService({
      log: new SupabaseNotificationDeliveryLog({ client: outbox }),
    });
    const afterRestart = await publishRegistrationSubmitted(submission, { service: restarted });

    expect(afterRestart?.duplicate).toBe(true);
    expect(outbox.events).toHaveLength(1);
  });
});

describe("storage failures never break workflows", () => {
  it("swallows an outbox error by default", async () => {
    const service = createSupabaseNotificationService(outbox);
    outbox.failNext = true;

    await expect(publishRegistrationSubmitted(submission, { service })).resolves.not.toThrow();
  });

  it("surfaces the error when configured to throw", async () => {
    const log = new SupabaseNotificationDeliveryLog({ client: outbox, throwOnError: true });
    const service = createNotificationService({ log });
    outbox.failNext = true;

    await expect(
      service.publish({
        name: "registration.submitted",
        scope: { organizationId: ORG },
        recipients: [{ id: REGISTRATION, kind: "player" }],
      }),
    ).rejects.toThrow(/unavailable/);
  });
});
