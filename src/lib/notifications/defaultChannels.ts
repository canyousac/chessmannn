// Phase 5.4 — default provider wiring for the shared notification service.
//
// The container asks this module which channels the environment supports. It is
// the only place that knows a concrete provider exists, and it registers through
// the Phase 5.1 channel registry, so no service, dispatcher or publisher code
// changes when a provider is added in a later phase.

import type { NotificationChannel } from "./channels";
import { InAppNotificationChannel } from "./inApp/channel";
import { WhatsAppNotificationChannel } from "./whatsapp/channel";

/** Channels available from the current environment. */
export function createDefaultChannels(): readonly NotificationChannel[] {
  const channels: NotificationChannel[] = [];

  const whatsapp = new WhatsAppNotificationChannel();
  // An unconfigured provider is not registered: the router then finds no
  // channel and the dispatcher keeps recording skipped / no_channel.
  if (whatsapp.available) channels.push(whatsapp);

  // Phase 5.5 — in-app inbox. Independent of WhatsApp: each channel decides on
  // its own whether it is available and whether it supports an event.
  const inApp = new InAppNotificationChannel();
  if (inApp.available) channels.push(inApp);

  return channels;
}
