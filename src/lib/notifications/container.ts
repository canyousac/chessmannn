// Phase 5.1 — dependency injection for the notification layer.
//
// Future providers plug in here (or via an explicit container in tests) and no
// calling code changes. The default container has zero channels registered, so
// nothing is delivered.
//
// Phase 5.3 — the shared service now persists through the Supabase outbox
// (SupabaseNotificationDeliveryLog) via injection only. The service itself is
// unchanged and still knows nothing about storage.

import type { NotificationChannel } from "./channels";
import {
  SupabaseChannelSettingsProvider,
  createDefaultChannelSettingsProvider,
  type ChannelSettingsProvider,
} from "./channelSettings";
import { createDefaultChannels } from "./defaultChannels";
import { createDefaultDeliveryLog } from "./defaultLog";
import type { NotificationDeliveryLog } from "./delivery";
import type { NotificationEventDefinition } from "./events";
import { NotificationService, type NotificationServiceOptions } from "./service";
import { SupabaseNotificationDeliveryLog, type NotificationRpcClient } from "./supabaseDeliveryLog";

let instance: NotificationService | null = null;
let logFactory: (() => NotificationDeliveryLog) | null = null;
let settingsFactory: (() => ChannelSettingsProvider | null) | null = null;

/**
 * Chooses the organization channel-settings gate the shared service enforces.
 * Bootstrap code and tests may override it; the default reads the saved
 * organization settings through the notification_channel_settings RPC.
 */
export function setNotificationChannelSettingsProviderFactory(
  factory: (() => ChannelSettingsProvider | null) | null,
): void {
  settingsFactory = factory;
  instance = null;
}

/** Builds an isolated service. Prefer this in tests. */
export function createNotificationService(
  options: NotificationServiceOptions = {},
): NotificationService {
  return new NotificationService(options);
}

/** Builds a service whose delivery log is the durable Supabase outbox. */
export function createSupabaseNotificationService(
  client: NotificationRpcClient,
  options: Omit<NotificationServiceOptions, "log"> = {},
): NotificationService {
  return new NotificationService({
    ...options,
    log: new SupabaseNotificationDeliveryLog({ client }),
    // Same client, same authority: the organization gate travels with the store.
    channelSettings: options.channelSettings ?? new SupabaseChannelSettingsProvider({ client }),
  });
}

/**
 * Chooses the delivery log the shared service is built with. Bootstrap code
 * calls this once with the Supabase-backed log; nothing else changes.
 */
export function setNotificationDeliveryLogFactory(
  factory: (() => NotificationDeliveryLog) | null,
): void {
  logFactory = factory;
  instance = null;
}

/** Registers the Supabase outbox as the durable store for the shared service. */
export function useSupabaseNotificationOutbox(client: NotificationRpcClient): void {
  setNotificationDeliveryLogFactory(() => new SupabaseNotificationDeliveryLog({ client }));
}

/**
 * The process-wide service every application module publishes through.
 *
 * Phase 5.4: delivery is enabled and the environment's providers are
 * registered here. With no provider configured the registry stays empty and the
 * dispatcher keeps recording skipped / no_channel exactly as before.
 */
export function getNotificationService(): NotificationService {
  if (!instance) {
    const channelSettings = (settingsFactory ?? createDefaultChannelSettingsProvider)();
    instance = createNotificationService({
      log: (logFactory ?? createDefaultDeliveryLog)(),
      deliveryEnabled: true,
      // The gate is server-side and authoritative: a client cannot ask for a
      // channel its organization has switched off.
      ...(channelSettings ? { channelSettings } : {}),
    });
    for (const channel of createDefaultChannels()) {
      if (!instance.channels.has(channel.id)) instance.channels.register(channel);
    }
  }
  return instance;
}

/** Replaces the shared service. Intended for bootstrap code and tests. */
export function setNotificationService(service: NotificationService | null): void {
  instance = service;
}

/** Plugs a delivery provider into the shared service. */
export function registerNotificationChannel(channel: NotificationChannel): void {
  getNotificationService().channels.register(channel);
}

/** Adds an event type from a future module without editing the registry file. */
export function registerNotificationEvent(entry: NotificationEventDefinition): void {
  getNotificationService().events.register(entry);
}
