// Phase 5.4 — the Meta WhatsApp Cloud API transport.
//
// Official Graph API over fetch only: no SDK, no Twilio, no third-party gateway.
// Endpoint: POST {base}/{version}/{phoneNumberId}/messages
// Message type: "template" only — free-form text is never sent.

import { whatsAppMessagesEndpoint, type WhatsAppConfig } from "./config";
import type { WhatsAppTemplateMessage } from "./templates";

/** Injectable fetch, so tests mock Meta and never touch the network. */
export type FetchLike = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{
  ok: boolean;
  status: number;
  headers?: { forEach: (callback: (value: string, key: string) => void) => void };
  json: () => Promise<unknown>;
  text?: () => Promise<string>;
}>;

export interface WhatsAppSendOutcome {
  ok: boolean;
  status: number;
  /** Meta's `messages[0].id` on success. */
  messageId: string | null;
  error: { code: string; message: string } | null;
  /** Raw parsed response body, kept for diagnostics. */
  response: unknown;
}

interface MetaResponse {
  messages?: { id?: string }[];
  error?: {
    message?: string;
    code?: number | string;
    type?: string;
    error_subcode?: number;
    details?: unknown;
    error_data?: { details?: unknown };
  };
}

function responseHeadersToRecord(headers?: {
  forEach: (callback: (value: string, key: string) => void) => void;
}): Record<string, string> {
  const values: Record<string, string> = {};
  headers?.forEach((value, key) => {
    values[key] = value;
  });
  return values;
}

/** Thin, dependency-free client for the one endpoint this phase needs. */
export class WhatsAppCloudClient {
  constructor(
    private readonly config: WhatsAppConfig,
    private readonly fetchImpl: FetchLike = (input: string, init) =>
      fetch(input, init as RequestInit) as unknown as ReturnType<FetchLike>,
  ) {}

  get endpoint(): string {
    return whatsAppMessagesEndpoint(this.config);
  }

  async sendTemplate(
    to: string,
    template: WhatsAppTemplateMessage,
    notificationEventName = "unknown",
  ): Promise<WhatsAppSendOutcome> {
    const requestPayload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template,
    } as const;
    const body = JSON.stringify(requestPayload);

    // TEMPORARY Phase 5.4 diagnostics. Authorization is deliberately excluded.
    // For bulk campaigns the {{1}} body parameter carries the organizer's
    // custom (potentially personal) message: log its length and shape, never
    // its content.
    const isCampaign = notificationEventName === "campaign.whatsapp_message";
    const loggedPayload = isCampaign
      ? {
          ...requestPayload,
          template: {
            ...template,
            components: template.components.map((component) =>
              component.type === "body"
                ? {
                    ...component,
                    parameters: component.parameters.map((parameter) => ({
                      ...parameter,
                      text: `<redacted:${parameter.text.length} chars>`,
                    })),
                  }
                : component,
            ),
          },
        }
      : requestPayload;
    console.info(
      "[WhatsApp][TEMP DEBUG] Meta request",
      JSON.stringify({
        notificationEventName,
        resolvedTemplateName: template.name,
        templateOverrideActive: Boolean(this.config.templateOverride),
        languageCode: template.language.code,
        phoneNumberId: this.config.phoneNumberId,
        whatsappBusinessAccountId: this.config.wabaId,
        apiVersion: this.config.apiVersion,
        requestUrl: this.endpoint,
        recipient: to,
        payload: loggedPayload,
      }),
    );

    let status = 0;
    let parsed: unknown = null;

    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          "Content-Type": "application/json",
        },
        body,
      });

      status = response.status;
      parsed = await response.json().catch(() => null);
      const payload = (parsed ?? {}) as MetaResponse;

      // TEMPORARY Phase 5.4 diagnostics. Meta error details are retained verbatim.
      console.info(
        "[WhatsApp][TEMP DEBUG] Meta response",
        JSON.stringify({
          httpStatus: status,
          responseHeaders: responseHeadersToRecord(response.headers),
          responseBody: parsed,
          metaErrorCode: payload.error?.code ?? null,
          metaErrorMessage: payload.error?.message ?? null,
          metaErrorDetails: payload.error?.error_data?.details ?? payload.error?.details ?? null,
        }),
      );

      if (!response.ok || payload.error) {
        return {
          ok: false,
          status,
          messageId: null,
          response: parsed,
          error: {
            code: payload.error?.code ? `meta_${payload.error.code}` : `http_${status}`,
            message: payload.error?.message ?? `Meta WhatsApp API returned HTTP ${status}.`,
          },
        };
      }

      return {
        ok: true,
        status,
        messageId: payload.messages?.[0]?.id ?? null,
        response: parsed,
        error: null,
      };
    } catch (error) {
      console.error(
        "[WhatsApp][TEMP DEBUG] Meta request failed before a response",
        JSON.stringify({
          requestUrl: this.endpoint,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return {
        ok: false,
        status,
        messageId: null,
        response: parsed,
        error: {
          code: "network_error",
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }
}
