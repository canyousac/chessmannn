// Phase 5.4 — provider registration (the only bootstrap surface).
//
// Registers WhatsAppNotificationChannel through the existing registry extension
// point. Nothing here touches NotificationService, the dispatcher, the
// publishers or the outbox.

import { getNotificationService, registerNotificationChannel } from "../container";
import { WhatsAppNotificationChannel, type WhatsAppChannelOptions } from "./channel";

let registered: WhatsAppNotificationChannel | null = null;

/**
 * Idempotently registers the WhatsApp channel on the shared service. Safe to
 * call from any server entry point; a missing configuration registers an
 * unavailable channel, which the router simply never selects.
 */
export function registerWhatsAppChannel(
  options: WhatsAppChannelOptions = {},
): WhatsAppNotificationChannel {
  const service = getNotificationService();
  const existing = service.channels.get("whatsapp");
  if (existing) return existing as WhatsAppNotificationChannel;

  const channel = new WhatsAppNotificationChannel(options);
  registerNotificationChannel(channel);
  registered = channel;
  return channel;
}

/** The registered instance, when registration already happened. */
export function registeredWhatsAppChannel(): WhatsAppNotificationChannel | null {
  return registered;
}
