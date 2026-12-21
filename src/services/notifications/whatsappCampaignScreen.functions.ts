// Bulk WhatsApp campaign — import-time opt-out screening (server surface).
//
// This is CHECK 1 only: after the organizer's Excel/CSV is parsed, the
// normalized numbers are screened here so opted-out contacts never become
// eligible campaign recipients. It does NOT replace the mandatory pre-send
// gate in `sendWhatsAppCampaignBatch`, which still runs for every recipient.
//
// Security: the organization comes from the authenticated session and the
// business phone number from server configuration — never from the browser.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeCampaignPhoneNumber } from "@/lib/notifications/whatsapp/phone";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";

import { campaignScreenSchema } from "./whatsappCampaign.schema";

export interface ExcludedRecipient {
  phone: string;
  /** User-facing reason, e.g. "Opted out (STOP)". */
  reason: string;
}

export interface CampaignScreenResult {
  /** Distinct, valid numbers submitted for screening. */
  screened: number;
  eligible: string[];
  excluded: ExcludedRecipient[];
}

export const screenCampaignRecipients = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => campaignScreenSchema.parse(data))
  .handler(async ({ data, context }): Promise<CampaignScreenResult> => {
    const org = await getCurrentOrganization(context);
    const phoneNumberId = (process.env["WHATSAPP_PHONE_NUMBER_ID"] ?? "").trim();

    // Authoritative normalization + de-duplication, never trusting the browser.
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const raw of data.recipients) {
      const phone = normalizeCampaignPhoneNumber(raw);
      if (!phone || seen.has(phone)) continue;
      seen.add(phone);
      unique.push(phone);
    }

    if (!phoneNumberId || unique.length === 0) {
      return { screened: unique.length, eligible: unique, excluded: [] };
    }

    const { screenOptedOutRecipients } = await import("./whatsappOptOut.server");
    const { eligible, excluded } = await screenOptedOutRecipients(
      context.supabase as never,
      org.id,
      phoneNumberId,
      unique,
    );

    return {
      screened: unique.length,
      eligible,
      excluded: excluded.map((entry) => ({
        phone: entry.phone,
        reason: entry.matchedKeyword ? `Opted out (${entry.matchedKeyword})` : "Opted out",
      })),
    };
  });
