// Phase 5.5 — InAppNotificationChannel.
//
// Implements the Phase 5.1 NotificationChannel contract and nothing more. It is
// registered through the default channel factory; NotificationService, the
// dispatcher, the publishers and the outbox are untouched.
//
// Delivery = one row per organization member in the in-app inbox, written by a
// SECURITY DEFINER RPC, so the anonymous public-registration path can notify
// organizers without holding INSERT on the table. send() never throws.

import type { ChannelSendResult, NotificationChannel } from "../channels";
import { createDefaultNotificationRpcClient } from "../defaultLog";
import type { NotificationEvent } from "../events";
import type { NotificationRpcClient } from "../supabaseDeliveryLog";
import type { NotificationChannelId, NotificationRecipient } from "../types";
import { resolveInAppContent } from "./presentation";

export interface InAppChannelOptions {
  /** Injectable client; omitted means "resolve from the environment". */
  client?: NotificationRpcClient | null;
}

export class InAppNotificationChannel implements NotificationChannel {
  readonly id: NotificationChannelId = "in_app";
  readonly label = "In-app";
  readonly available: boolean;

  private readonly client: NotificationRpcClient | null;

  constructor(options: InAppChannelOptions = {}) {
    this.client =
      options.client !== undefined ? options.client : createDefaultNotificationRpcClient();
    this.available = this.client !== null;
  }

  /** Organizer-facing: addressable whenever the event has in-app content. */
  supports(_recipient: NotificationRecipient, event: NotificationEvent): boolean {
    return this.available && resolveInAppContent(event) !== null;
  }

  async send(
    event: NotificationEvent,
    recipient: NotificationRecipient,
  ): Promise<ChannelSendResult> {
    const base = { channel: this.id, recipientId: recipient.id } as const;

    if (!this.client) {
      return {
        ...base,
        status: "skipped",
        error: { code: "not_configured", message: "In-app storage is not configured." },
      };
    }

    const content = resolveInAppContent(event);
    if (!content) {
      return {
        ...base,
        status: "skipped",
        error: { code: "no_content", message: `No in-app content for "${event.name}".` },
      };
    }

    try {
      const { data, error } = await this.client.rpc("app_notification_publish", {
        _event_type: event.name,
        _dedupe_key: event.idempotencyKey,
        _organization_id: event.scope.organizationId,
        _tournament_id: event.scope.tournamentId ?? null,
        _priority: content.priority,
        _title: content.title,
        _body: content.body,
        _deep_link_tab: content.tab,
        _deep_link_ref: content.ref,
        _metadata: {
          icon: content.icon,
          registration_id: event.payload["registration_id"] ?? null,
          payment_id: event.payload["payment_id"] ?? null,
        },
      });

      if (error) {
        return { ...base, status: "failed", error: { code: "rpc_error", message: error.message } };
      }

      return {
        ...base,
        status: typeof data === "number" && data === 0 ? "skipped" : "sent",
      };
    } catch (error) {
      return {
        ...base,
        status: "failed",
        error: {
          code: "provider_error",
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }
}
