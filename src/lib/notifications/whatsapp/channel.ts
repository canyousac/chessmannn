// Phase 5.4 — WhatsAppNotificationChannel.
//
// Implements the Phase 5.1 NotificationChannel contract and nothing more. It is
// registered through registerNotificationChannel(); NotificationService, the
// dispatcher, the publishers and the outbox are untouched.
//
// Guarantees:
//   * configuration is validated at construction; missing config => available
//     false, so the router never selects this channel and the dispatcher keeps
//     recording skipped / no_channel.
//   * send() never throws: Meta errors become a "failed" ChannelSendResult, so
//     registration, payment and confirmation workflows always complete.

import type { ChannelSendResult, NotificationChannel } from "../channels";
import type { NotificationEvent } from "../events";
import type { NotificationChannelId, NotificationRecipient } from "../types";
import { WhatsAppCloudClient, type FetchLike } from "./client";
import { normalizeWhatsAppNumber, resolveWhatsAppConfig, type WhatsAppConfig } from "./config";
import {
  buildTemplateMessage,
  resolveTemplateForEvent,
  type TemplateResolutionOptions,
} from "./templates";

export interface WhatsAppChannelOptions {
  /** Explicit config; omitted means "resolve from environment variables". */
  config?: WhatsAppConfig | null;
  /** Environment source, injectable in tests. */
  env?: Record<string, string | undefined>;
  /** Injectable fetch so tests never call Meta. */
  fetchImpl?: FetchLike;
}

export class WhatsAppNotificationChannel implements NotificationChannel {
  readonly id: NotificationChannelId = "whatsapp";
  readonly label = "WhatsApp";
  readonly available: boolean;
  /** Required env vars that were missing at initialization. */
  readonly missingConfig: readonly string[];

  private readonly client: WhatsAppCloudClient | null;
  private readonly language: string;
  private readonly templateOverride: string | null;
  private readonly templateOptions: TemplateResolutionOptions;

  constructor(options: WhatsAppChannelOptions = {}) {
    const resolved =
      options.config !== undefined
        ? { config: options.config, missing: options.config ? [] : ["WHATSAPP_CONFIG"] }
        : resolveWhatsAppConfig(options.env);

    this.missingConfig = resolved.missing;
    this.available = resolved.config !== null;
    this.language = resolved.config?.defaultLanguage ?? "en_US";
    this.templateOverride = resolved.config?.templateOverride ?? null;
    this.templateOptions = {
      registrationConfirmedV2: resolved.config?.registrationConfirmedV2 ?? false,
      v2TemplatesEnabled: resolved.config?.v2TemplatesEnabled ?? false,
      ...(resolved.config?.approvedV2Templates && resolved.config.approvedV2Templates.length > 0
        ? { approvedV2Templates: resolved.config.approvedV2Templates }
        : {}),
    };

    this.client = resolved.config
      ? new WhatsAppCloudClient(
          resolved.config,
          ...((options.fetchImpl ? [options.fetchImpl] : []) as [FetchLike?]),
        )
      : null;
  }

  /** Addressable when the event has a template and the recipient has a number. */
  supports(recipient: NotificationRecipient, event: NotificationEvent): boolean {
    if (!this.available) return false;
    if (
      !resolveTemplateForEvent(
        event.name,
        this.templateOverride,
        this.templateOptions,
        event.payload,
      )
    ) {
      return false;
    }
    return normalizeWhatsAppNumber(recipient.addresses?.whatsapp) !== null;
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
        error: {
          code: "not_configured",
          message: `WhatsApp is not configured (missing: ${this.missingConfig.join(", ")}).`,
        },
      };
    }

    const to = normalizeWhatsAppNumber(recipient.addresses?.whatsapp);
    if (!to) {
      return {
        ...base,
        status: "skipped",
        error: { code: "no_phone_number", message: "Recipient has no WhatsApp number." },
      };
    }

    const template = buildTemplateMessage(
      event,
      recipient,
      this.language,
      this.templateOverride,
      this.templateOptions,
    );
    if (!template) {
      return {
        ...base,
        status: "skipped",
        error: {
          code: "no_template",
          message: `No WhatsApp template is mapped for "${event.name}".`,
        },
      };
    }

    const outcome = await this.client.sendTemplate(to, template, event.name);
    if (!outcome.ok) {
      return {
        ...base,
        status: "failed",
        error: outcome.error ?? { code: "unknown_error", message: "WhatsApp send failed." },
      };
    }

    return {
      ...base,
      status: "sent",
      ...(outcome.messageId ? { providerMessageId: outcome.messageId } : {}),
    };
  }
}
