// Phase 5.1 — the notification channel abstraction and registry.
//
// No channel is implemented in this phase. A future provider implements
// NotificationChannel and registers itself; the dispatcher needs no change.

import type { NotificationEvent } from "./events";
import { NotificationError, type NotificationChannelId, type NotificationRecipient } from "./types";

/** What a provider reports back for one recipient on one channel. */
export interface ChannelSendResult {
  channel: NotificationChannelId;
  recipientId: string;
  status: "sent" | "skipped" | "failed";
  /** Provider-side identifier, when the provider returns one. */
  providerMessageId?: string;
  error?: { code: string; message: string };
}

/**
 * The contract every delivery provider implements in a later phase.
 * Implementations must be side-effect free at construction time.
 */
export interface NotificationChannel {
  readonly id: NotificationChannelId;
  readonly label: string;
  /** False while a channel is declared but has no working provider. */
  readonly available: boolean;
  /** A recipient is addressable on this channel (contact present, opted in). */
  supports(recipient: NotificationRecipient, event: NotificationEvent): boolean;
  /** Perform the actual delivery. Never called in Phase 5.1. */
  send(event: NotificationEvent, recipient: NotificationRecipient): Promise<ChannelSendResult>;
}

/** Registry of channel implementations, populated by dependency injection. */
export class NotificationChannelRegistry {
  private readonly channels = new Map<NotificationChannelId, NotificationChannel>();

  register(channel: NotificationChannel): this {
    if (this.channels.has(channel.id)) {
      throw new NotificationError(
        "channel_already_registered",
        `Notification channel "${channel.id}" is already registered.`,
      );
    }
    this.channels.set(channel.id, channel);
    return this;
  }

  get(id: NotificationChannelId): NotificationChannel | undefined {
    return this.channels.get(id);
  }

  has(id: NotificationChannelId): boolean {
    return this.channels.has(id);
  }

  list(): readonly NotificationChannel[] {
    return [...this.channels.values()];
  }

  listAvailable(): readonly NotificationChannel[] {
    return this.list().filter((channel) => channel.available);
  }
}

/**
 * Resolves which channels an event should attempt. Kept separate from the
 * dispatcher so routing rules (settings, opt-outs, quiet hours) can grow here.
 */
export interface ChannelRouter {
  route(event: NotificationEvent, recipient: NotificationRecipient): readonly NotificationChannel[];
}

/**
 * Default router: intersect the event's requested channels with the registered
 * and available channels that support the recipient. With no providers
 * registered, this correctly returns nothing.
 */
export class DefaultChannelRouter implements ChannelRouter {
  constructor(private readonly registry: NotificationChannelRegistry) {}

  route(
    event: NotificationEvent,
    recipient: NotificationRecipient,
  ): readonly NotificationChannel[] {
    return event.channels
      .map((id) => this.registry.get(id))
      .filter((channel): channel is NotificationChannel => Boolean(channel?.available))
      .filter((channel) => channel.supports(recipient, event));
  }
}
