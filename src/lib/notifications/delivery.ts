// Phase 5.1 — delivery log models and the sink interface.
//
// No persistence in this phase. The in-memory sink exists so the dispatcher is
// testable and so a Supabase-backed sink can be dropped in later without any
// change to the service or the dispatcher.

import type { NotificationEvent } from "./events";
import type { NotificationChannelId, NotificationPriority, NotificationScope } from "./types";

/** Lifecycle of one delivery record. */
export type DeliveryStatus = "pending" | "routed" | "sent" | "failed" | "skipped" | "suppressed";

/** One notification event as it was accepted by the service. */
export interface NotificationEventRecord {
  id: string;
  eventName: string;
  scope: NotificationScope;
  priority: NotificationPriority;
  payload: Readonly<Record<string, unknown>>;
  recipientIds: readonly string[];
  channels: readonly NotificationChannelId[];
  idempotencyKey: string | null;
  occurredAt: string;
  recordedAt: string;
}

/** One (event × recipient × channel) delivery row. */
export interface NotificationDeliveryRecord {
  id: string;
  eventId: string;
  eventName: string;
  recipientId: string;
  channel: NotificationChannelId;
  status: DeliveryStatus;
  attempts: number;
  providerMessageId: string | null;
  error: { code: string; message: string } | null;
  createdAt: string;
  updatedAt: string;
}

/** Where event and delivery records are written. */
export interface NotificationDeliveryLog {
  recordEvent(record: NotificationEventRecord): Promise<void>;
  recordDelivery(record: NotificationDeliveryRecord): Promise<void>;
  /** Idempotency support; a persistent sink answers from storage. */
  hasEvent(idempotencyKey: string): Promise<boolean>;
}

/** Default sink: keeps records in memory. Nothing leaves the process. */
export class InMemoryDeliveryLog implements NotificationDeliveryLog {
  readonly events: NotificationEventRecord[] = [];
  readonly deliveries: NotificationDeliveryRecord[] = [];

  async recordEvent(record: NotificationEventRecord): Promise<void> {
    this.events.push(record);
  }

  async recordDelivery(record: NotificationDeliveryRecord): Promise<void> {
    this.deliveries.push(record);
  }

  async hasEvent(idempotencyKey: string): Promise<boolean> {
    return this.events.some((event) => event.idempotencyKey === idempotencyKey);
  }
}

/** Shapes a validated event into the record the log stores. */
export function toEventRecord(
  id: string,
  event: NotificationEvent,
  recordedAt: string,
): NotificationEventRecord {
  return {
    id,
    eventName: event.name,
    scope: event.scope,
    priority: event.priority,
    payload: event.payload,
    recipientIds: event.recipients.map((recipient) => recipient.id),
    channels: event.channels,
    idempotencyKey: event.idempotencyKey,
    occurredAt: event.occurredAt,
    recordedAt,
  };
}
