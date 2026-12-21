// Phase 5.1 — the notification dispatcher.
//
// Turns one validated event into per-recipient, per-channel delivery records.
// With no channels registered (the Phase 5.1 state) every delivery is recorded
// as "skipped" and nothing is sent.

import {
  DefaultChannelRouter,
  type ChannelRouter,
  type NotificationChannelRegistry,
} from "./channels";
import {
  DEFAULT_CHANNEL_SETTINGS,
  type ChannelSettingsProvider,
  type OrganizationChannelSettings,
} from "./channelSettings";
import type { NotificationEvent } from "./events";
import { type NotificationDeliveryLog, type NotificationDeliveryRecord } from "./delivery";

export interface DispatchResult {
  eventId: string;
  eventName: string;
  deliveries: readonly NotificationDeliveryRecord[];
  /** True when no channel was able to take the event. */
  noRoute: boolean;
}

export interface DispatcherOptions {
  channels: NotificationChannelRegistry;
  log: NotificationDeliveryLog;
  router?: ChannelRouter;
  /**
   * Phase 5.8 — organization channel settings gate. When a channel is disabled
   * for the event's organization it is never routed: no provider call, no
   * delivery job. Omitted means "no gate" (every registered channel allowed).
   */
  channelSettings?: ChannelSettingsProvider;
  now?: () => Date;
  newId?: () => string;
  /** Off in Phase 5.1: records routing decisions without calling providers. */
  deliveryEnabled?: boolean;
}

export class NotificationDispatcher {
  private readonly channels: NotificationChannelRegistry;
  private readonly log: NotificationDeliveryLog;
  private readonly router: ChannelRouter;
  private readonly channelSettings: ChannelSettingsProvider | null;
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly deliveryEnabled: boolean;

  constructor(options: DispatcherOptions) {
    this.channels = options.channels;
    this.log = options.log;
    this.router = options.router ?? new DefaultChannelRouter(options.channels);
    this.channelSettings = options.channelSettings ?? null;
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.deliveryEnabled = options.deliveryEnabled ?? false;
  }

  /** Resolves the organization gate once per event (never per recipient). */
  private async resolveSettings(event: NotificationEvent): Promise<OrganizationChannelSettings> {
    if (!this.channelSettings) {
      return Object.freeze({ in_app: true, whatsapp: true, email: true, sms: true, push: true });
    }
    const settings = await this.channelSettings.resolve(event.scope.organizationId);
    return settings ?? DEFAULT_CHANNEL_SETTINGS;
  }

  async dispatch(eventId: string, event: NotificationEvent): Promise<DispatchResult> {
    const deliveries: NotificationDeliveryRecord[] = [];
    const settings = await this.resolveSettings(event);

    for (const recipient of event.recipients) {
      const routed = this.router.route(event, recipient);
      const allowed = routed.filter((channel) => settings[channel.id] !== false);
      const blocked = routed.filter((channel) => settings[channel.id] === false);

      // A disabled channel is recorded as skipped and NOT delivered: the
      // provider is never called and no channel job is created.
      for (const channel of blocked) {
        deliveries.push(
          this.record(eventId, event, recipient.id, channel.id, {
            status: "skipped",
            error: {
              code: "channel_disabled",
              message: `The ${channel.id} channel is disabled for this organization.`,
            },
          }),
        );
      }

      if (routed.length === 0) {
        deliveries.push(
          this.record(eventId, event, recipient.id, event.channels[0] ?? "in_app", {
            status: "skipped",
            error: { code: "no_channel", message: "No delivery provider is registered." },
          }),
        );
        continue;
      }

      for (const channel of allowed) {
        if (!this.deliveryEnabled) {
          deliveries.push(
            this.record(eventId, event, recipient.id, channel.id, { status: "routed" }),
          );
          continue;
        }

        try {
          const result = await channel.send(event, recipient);
          deliveries.push(
            this.record(eventId, event, recipient.id, channel.id, {
              status: result.status === "sent" ? "sent" : result.status,
              attempts: 1,
              providerMessageId: result.providerMessageId ?? null,
              error: result.error ?? null,
            }),
          );
        } catch (error) {
          deliveries.push(
            this.record(eventId, event, recipient.id, channel.id, {
              status: "failed",
              attempts: 1,
              error: {
                code: "provider_error",
                message: error instanceof Error ? error.message : String(error),
              },
            }),
          );
        }
      }
    }

    for (const delivery of deliveries) {
      await this.log.recordDelivery(delivery);
    }

    return {
      eventId,
      eventName: event.name,
      deliveries,
      noRoute: deliveries.every((delivery) => delivery.status === "skipped"),
    };
  }

  private record(
    eventId: string,
    event: NotificationEvent,
    recipientId: string,
    channel: NotificationDeliveryRecord["channel"],
    patch: Partial<NotificationDeliveryRecord> & { status: NotificationDeliveryRecord["status"] },
  ): NotificationDeliveryRecord {
    const timestamp = this.now().toISOString();
    return {
      id: this.newId(),
      eventId,
      eventName: event.name,
      recipientId,
      channel,
      attempts: 0,
      providerMessageId: null,
      error: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      ...patch,
    };
  }
}
