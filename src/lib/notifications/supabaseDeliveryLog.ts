// Phase 5.3 — Supabase-backed notification delivery log (outbox persistence).
//
// The NotificationService and dispatcher only know the NotificationDeliveryLog
// interface, so swapping this in is pure dependency injection: no publisher,
// no workflow and no service code changes.
//
// All writes go through SECURITY DEFINER RPCs
// (notification_outbox_record_event / _record_delivery / _has_event) so no
// client role holds INSERT on the outbox tables and the anonymous public
// registration path can still record its own event.

import type {
  NotificationDeliveryLog,
  NotificationDeliveryRecord,
  NotificationEventRecord,
} from "./delivery";

/** Minimal shape this log needs from a Supabase client. */
export interface NotificationRpcClient {
  rpc(
    fn: string,
    params: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface SupabaseNotificationDeliveryLogOptions {
  client: NotificationRpcClient;
  /**
   * Best effort by default: notification persistence must never break a
   * business workflow. Set true in tests to surface storage errors.
   */
  throwOnError?: boolean;
  onError?: (operation: string, message: string) => void;
}

/** Phase 5.4 — backoff a future retry worker consumes (5 minutes). */
const RETRY_BACKOFF_MS = 5 * 60 * 1000;

interface RecordEventResult {
  event_id?: string | null;
  inserted?: boolean | null;
}

/** Durable delivery log stored in the Supabase notification outbox tables. */
export class SupabaseNotificationDeliveryLog implements NotificationDeliveryLog {
  private readonly client: NotificationRpcClient;
  private readonly throwOnError: boolean;
  private readonly onError: (operation: string, message: string) => void;

  constructor(options: SupabaseNotificationDeliveryLogOptions) {
    this.client = options.client;
    this.throwOnError = options.throwOnError ?? false;
    this.onError =
      options.onError ??
      ((operation, message) => {
        console.warn(`[notifications] ${operation} failed: ${message}`);
      });
  }

  async recordEvent(record: NotificationEventRecord): Promise<void> {
    await this.call("notification_outbox_record_event", {
      _event_id: record.id,
      _event_name: record.eventName,
      _organization_id: record.scope.organizationId,
      _tournament_id: record.scope.tournamentId ?? null,
      _payload: record.payload,
      _priority: record.priority,
      _idempotency_key: record.idempotencyKey,
      _recipient_ids: [...record.recipientIds],
      _channels: [...record.channels],
      _occurred_at: record.occurredAt,
    });
  }

  async recordDelivery(record: NotificationDeliveryRecord): Promise<void> {
    // Phase 5.4: attempted deliveries carry retry metadata for a future worker.
    // Derived here (storage concern) so the dispatcher stays unchanged.
    const attempted = record.attempts > 0;
    const lastAttemptAt = attempted ? record.updatedAt : null;
    const nextRetryAt =
      attempted && record.status === "failed"
        ? new Date(new Date(record.updatedAt).getTime() + RETRY_BACKOFF_MS).toISOString()
        : null;

    await this.call("notification_outbox_record_delivery", {
      _delivery_id: record.id,
      _event_id: record.eventId,
      _recipient: record.recipientId,
      _channel: record.channel,
      _status: record.status,
      _attempt_count: record.attempts,
      _error_message: record.error ? `${record.error.code}: ${record.error.message}` : null,
      _provider_message_id: record.providerMessageId,
      _last_attempt_at: lastAttemptAt,
      _next_retry_at: nextRetryAt,
    });
  }

  async hasEvent(idempotencyKey: string): Promise<boolean> {
    const data = await this.call("notification_outbox_has_event", {
      _idempotency_key: idempotencyKey,
    });
    return data === true;
  }

  /** Exposed for callers that need the stored event id (e.g. a future worker). */
  static readEventResult(data: unknown): RecordEventResult | null {
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return data as RecordEventResult;
    }
    return null;
  }

  private async call(fn: string, params: Record<string, unknown>): Promise<unknown> {
    try {
      const { data, error } = await this.client.rpc(fn, params);
      if (error) {
        if (this.throwOnError) throw new Error(error.message);
        this.onError(fn, error.message);
        return null;
      }
      return data;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (this.throwOnError) throw error instanceof Error ? error : new Error(message);
      this.onError(fn, message);
      return null;
    }
  }
}
