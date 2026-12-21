// Organizer bulk WhatsApp campaign — server surface.
//
// This is NOT a second WhatsApp integration. Every message goes through the
// same path as `payment_rejected_v2`:
//   publishNotificationSafely -> NotificationService -> dispatcher ->
//   WhatsAppNotificationChannel -> WhatsAppCloudClient -> Meta Graph API,
// with the Supabase outbox recording the event and per-recipient delivery, so
// the campaign appears in the existing Notification Center history and stats.
//
// Only two things are campaign-specific: the recipients come from an uploaded
// file (they need not be ChessManager players) and the body variable {{1}} is
// the organizer's own message.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { publishNotificationSafely } from "@/lib/notifications/publishers";
import type { NotificationRecipient } from "@/lib/notifications/types";
import {
  CAMPAIGN_BANNER_KEY,
  CAMPAIGN_MESSAGE_KEY,
  WHATSAPP_CAMPAIGN_EVENT,
  isMetaReadyRecipient,
  normalizeCampaignMessage,
  normalizeCampaignPhoneNumber,
} from "@/lib/notifications/whatsapp";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";

import { CAMPAIGN_MESSAGE_MAX, campaignBatchSchema } from "./whatsappCampaign.schema";

export type CampaignRecipientStatus = "sent" | "failed" | "skipped";

export interface CampaignRecipientResult {
  phone: string;
  status: CampaignRecipientStatus;
  providerMessageId: string | null;
  error: string | null;
}

export interface CampaignBatchResult {
  campaignId: string;
  sent: number;
  failed: number;
  results: CampaignRecipientResult[];
}

/**
 * Meta (#132018) rejects template parameters containing newlines, carriage
 * returns, tabs or runs of five or more spaces. The organizer composes
 * multi-line text in the UI; here at the server boundary every whitespace
 * run collapses to one normal space so {{1}} is a single-line parameter.
 * Punctuation, emoji and URLs are preserved exactly.
 */
function sanitizeParameter(message: string): string {
  return normalizeCampaignMessage(message);
}

/**
 * Validates the final {{1}} parameter before ANY Meta call. Logs only
 * metadata — never the message content. Returns the failure reason, or null
 * when the parameter is safe to send.
 */
function validateCampaignParameter(message: string): string | null {
  if (!message) return "invalid_message: the message is empty after normalization.";
  if (/[\n\r\t]/.test(message) || / {5,}/.test(message)) {
    console.error("[WhatsApp campaign] normalized message failed Meta safety check", {
      length: message.length,
    });
    return "invalid_message: the message still contains characters Meta rejects.";
  }
  if (message.length > CAMPAIGN_MESSAGE_MAX) {
    return `invalid_message: the message exceeds ${CAMPAIGN_MESSAGE_MAX} characters.`;
  }
  return null;
}

/**
 * The banner must be a public URL Meta can fetch, and it must belong to this
 * project's public storage so a caller cannot make the send fetch arbitrary
 * hosts.
 */
function assertOwnPublicBanner(bannerUrl: string, supabaseUrl: string): void {
  const publicPrefix = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/`;
  if (!bannerUrl.startsWith(publicPrefix)) {
    throw new Error("The banner must be uploaded through ChessManager before sending.");
  }
}

/**
 * Sends ONE batch of a campaign. The client walks the recipient list in
 * batches so a single failure never stops the campaign and progress is
 * reportable; each recipient is published as its own notification event with a
 * deterministic idempotency key, so re-running a batch never double-sends.
 */
export const sendWhatsAppCampaignBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => campaignBatchSchema.parse(data))
  .handler(async ({ data, context }): Promise<CampaignBatchResult> => {
    const org = await getCurrentOrganization(context);
    const supabaseUrl = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
    if (supabaseUrl) assertOwnPublicBanner(data.bannerUrl, supabaseUrl);

    // Business number that owns the opt-out scope. Same env config the
    // sending client uses; no new configuration surface.
    const phoneNumberId = (process.env["WHATSAPP_PHONE_NUMBER_ID"] ?? "").trim();

    const message = sanitizeParameter(data.message);

    // Validate the final {{1}} parameter before ANY Meta call: a bad message
    // fails every recipient of this batch with a clear reason instead of
    // burning a Meta send that would be rejected with (#132018).
    const messageError = validateCampaignParameter(message);
    if (messageError) {
      return {
        campaignId: data.campaignId,
        sent: 0,
        failed: data.recipients.length,
        results: data.recipients.map((raw) => ({
          phone: raw,
          status: "failed" as const,
          providerMessageId: null,
          error: messageError,
        })),
      };
    }

    const results: CampaignRecipientResult[] = [];
    // Authoritative normalization happens here, never only in the browser.
    const seen = new Set<string>();

    for (const raw of data.recipients) {
      const phone = normalizeCampaignPhoneNumber(raw);
      if (!phone || !isMetaReadyRecipient(phone)) {
        results.push({
          phone: raw,
          status: "skipped",
          providerMessageId: null,
          error: "invalid_number: not a usable WhatsApp number.",
        });
        continue;
      }
      if (seen.has(phone)) {
        results.push({
          phone,
          status: "skipped",
          providerMessageId: null,
          error: "duplicate: this number appears more than once in this batch.",
        });
        continue;
      }
      seen.add(phone);

      // Safe diagnostic: recipient shape only, never message content or tokens.
      console.info("[WhatsApp campaign] recipient normalized", {
        campaignId: data.campaignId,
        digits: phone.length,
        countryCode: phone.slice(0, 2),
        metaReady: true,
      });

      // CHECK 2 — mandatory pre-send suppression gate. Someone may have sent
      // STOP after the campaign was created but before this batch is sent.
      if (phoneNumberId) {
        const { isWhatsAppContactOptedOut } = await import("./whatsappOptOut.server");
        const optedOut = await isWhatsAppContactOptedOut(
          context.supabase as never,
          org.id,
          phoneNumberId,
          phone,
        );
        if (optedOut) {
          console.info("[WhatsApp campaign] recipient suppressed", {
            campaignId: data.campaignId,
            reason: "opted_out",
          });
          results.push({
            phone,
            status: "skipped",
            providerMessageId: null,
            error: "Recipient opted out",
          });
          continue;
        }
      }

      const recipient: NotificationRecipient = {
        id: `campaign:${data.campaignId}:${phone}`,
        kind: "player",
        name: phone,
        addresses: { whatsapp: phone },
      };

      const outcome = await publishNotificationSafely({
        name: WHATSAPP_CAMPAIGN_EVENT,
        scope: { organizationId: org.id },
        recipients: [recipient],
        channels: ["whatsapp"],
        idempotencyKey: `campaign:${data.campaignId}:${phone}`,
        payload: {
          campaign_id: data.campaignId,
          campaign_name: data.campaignName,
          organization_id: org.id,
          sent_by: context.userId,
          [CAMPAIGN_MESSAGE_KEY]: message,
          [CAMPAIGN_BANNER_KEY]: data.bannerUrl,
          phone,
          player_name: phone,
          tournament_name: data.campaignName,
          total_recipients: data.totalRecipients,
        },
      });

      const delivery = (outcome?.deliveries ?? []).find((entry) => entry.channel === "whatsapp");
      if (!outcome) {
        results.push({
          phone,
          status: "failed",
          providerMessageId: null,
          error: "notification_error: the message could not be published.",
        });
        continue;
      }
      if (outcome.duplicate) {
        results.push({
          phone,
          status: "skipped",
          providerMessageId: null,
          error: "duplicate: this recipient was already sent in this campaign.",
        });
        continue;
      }
      if (!delivery) {
        results.push({
          phone,
          status: "failed",
          providerMessageId: null,
          error: "no_channel: WhatsApp is not available for this organization.",
        });
        continue;
      }

      results.push({
        phone,
        status:
          delivery.status === "sent" ? "sent" : delivery.status === "failed" ? "failed" : "skipped",
        providerMessageId: delivery.providerMessageId ?? null,
        error: delivery.error ? `${delivery.error.code}: ${delivery.error.message}` : null,
      });
    }

    return {
      campaignId: data.campaignId,
      sent: results.filter((entry) => entry.status === "sent").length,
      failed: results.filter((entry) => entry.status !== "sent").length,
      results,
    };
  });
