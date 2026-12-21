// Phase 5.1 — the single notification service.
//
// The only entry point application modules use. Callers publish an event; they
// never know which channel, provider or template handles it. Phase 5.1
// validates, records and routes — it sends nothing.

import type { NotificationChannelRegistry } from "./channels";
import type { ChannelSettingsProvider } from "./channelSettings";
import type { ChannelRouter } from "./channels";
import {
  createDefaultEventRegistry,
  NotificationEventRegistry,
  type NotificationEvent,
  type NotificationEventInput,
} from "./events";
import { InMemoryDeliveryLog, toEventRecord, type NotificationDeliveryLog } from "./delivery";
import { NotificationDispatcher, type DispatchResult } from "./dispatcher";
import { NotificationChannelRegistry as ChannelRegistry } from "./channels";
import { NotificationError } from "./types";

export interface NotificationServiceOptions {
  events?: NotificationEventRegistry;
  channels?: NotificationChannelRegistry;
  log?: NotificationDeliveryLog;
  router?: ChannelRouter;
  /**
   * Phase 5.8 — organization channel settings gate, enforced in the dispatcher.
   * Omitted means "no gate" for an explicitly constructed service.
   */
  channelSettings?: ChannelSettingsProvider;
  dispatcher?: NotificationDispatcher;
  now?: () => Date;
  newId?: () => string;
  /** Off in Phase 5.1. Turning it on lets registered providers actually send. */
  deliveryEnabled?: boolean;
}

export interface PublishResult extends DispatchResult {
  /** True when the idempotency key was already recorded and nothing ran. */
  duplicate: boolean;
}

export class NotificationService {
  readonly events: NotificationEventRegistry;
  readonly channels: NotificationChannelRegistry;
  readonly log: NotificationDeliveryLog;

  private readonly dispatcher: NotificationDispatcher;
  private readonly now: () => Date;
  private readonly newId: () => string;

  constructor(options: NotificationServiceOptions = {}) {
    this.events = options.events ?? createDefaultEventRegistry();
    this.channels = options.channels ?? new ChannelRegistry();
    this.log = options.log ?? new InMemoryDeliveryLog();
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.dispatcher =
      options.dispatcher ??
      new NotificationDispatcher({
        channels: this.channels,
        log: this.log,
        ...(options.router ? { router: options.router } : {}),
        ...(options.channelSettings ? { channelSettings: options.channelSettings } : {}),
        now: this.now,
        newId: this.newId,
        deliveryEnabled: options.deliveryEnabled ?? false,
      });
  }

  /** Normalizes and validates raw input into a dispatchable event. */
  buildEvent(input: NotificationEventInput): NotificationEvent {
    const definition = this.events.require(input.name);

    if (input.recipients.length === 0) {
      throw new NotificationError(
        "no_recipients",
        `Notification event "${input.name}" was published without recipients.`,
      );
    }
    if (!input.scope.organizationId) {
      throw new NotificationError(
        "missing_scope",
        `Notification event "${input.name}" was published without an organization.`,
      );
    }

    const channels =
      input.channels && input.channels.length > 0
        ? [...input.channels]
        : [...definition.defaultChannels];

    return Object.freeze({
      name: definition.name,
      definition,
      scope: input.scope,
      recipients: Object.freeze([...input.recipients]),
      payload: Object.freeze({ ...(input.payload ?? {}) }),
      channels: Object.freeze(channels),
      priority: input.priority ?? definition.priority,
      idempotencyKey: input.idempotencyKey ?? null,
      occurredAt: input.occurredAt ?? this.now().toISOString(),
    });
  }

  /**
   * The one method application modules call. Publishing is fire-and-record in
   * Phase 5.1: the event is validated, logged and routed, never delivered.
   */
  async publish(input: NotificationEventInput): Promise<PublishResult> {
    const event = this.buildEvent(input);

    if (event.idempotencyKey && (await this.log.hasEvent(event.idempotencyKey))) {
      return {
        eventId: "",
        eventName: event.name,
        deliveries: [],
        noRoute: true,
        duplicate: true,
      };
    }

    const eventId = this.newId();
    await this.log.recordEvent(toEventRecord(eventId, event, this.now().toISOString()));

    const dispatched = await this.dispatcher.dispatch(eventId, event);
    return { ...dispatched, duplicate: false };
  }
}
