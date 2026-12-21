// Organizer bulk WhatsApp campaign — input validation.
//
// The campaign reuses the existing notification pipeline end to end; only the
// recipients (an uploaded file) and the message body ({{1}}) are new.

import { z } from "zod";

/** Recipients sent per server call. Keeps one request short and retryable. */
export const CAMPAIGN_BATCH_SIZE = 25;

/** Meta rejects body parameters longer than 1024 characters. */
export const CAMPAIGN_MESSAGE_MAX = 1024;

export const campaignBatchSchema = z.object({
  /** Stable campaign identity shared by every batch of one send. */
  campaignId: z.string().uuid(),
  campaignName: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(CAMPAIGN_MESSAGE_MAX),
  /** Public URL of the uploaded banner — the template's IMAGE header. */
  bannerUrl: z.string().trim().url(),
  /** Already-normalized, de-duplicated phone numbers for THIS batch. */
  recipients: z.array(z.string().trim().min(6).max(20)).min(1).max(CAMPAIGN_BATCH_SIZE),
  /** Campaign-wide recipient count, recorded on every event for reporting. */
  totalRecipients: z.number().int().min(1),
});

export type CampaignBatchInput = z.infer<typeof campaignBatchSchema>;

/** Largest uploaded list screened for opt-outs in one server call. */
export const CAMPAIGN_SCREEN_MAX = 5000;

/**
 * Import-time opt-out screening input: the raw values parsed from the upload.
 * Normalization and de-duplication are re-applied on the server.
 */
export const campaignScreenSchema = z.object({
  recipients: z.array(z.string().trim().min(1).max(32)).max(CAMPAIGN_SCREEN_MAX),
});
