/**
 * Phase 5.4 — WhatsApp provider public surface.
 */

export { WhatsAppNotificationChannel, type WhatsAppChannelOptions } from "./channel";
export { WhatsAppCloudClient, type FetchLike, type WhatsAppSendOutcome } from "./client";
export {
  WHATSAPP_REQUIRED_ENV_VARS,
  normalizeWhatsAppNumber,
  resolveWhatsAppConfig,
  whatsAppMessagesEndpoint,
  type WhatsAppConfig,
  type WhatsAppConfigResult,
} from "./config";
export {
  INDIA_COUNTRY_CODE,
  formatCampaignPhoneForDisplay,
  isMetaReadyRecipient,
  normalizeCampaignPhoneNumber,
} from "./phone";
export {
  CAMPAIGN_BANNER_KEY,
  CAMPAIGN_MESSAGE_KEY,
  WHATSAPP_CAMPAIGN_EVENT,
  WHATSAPP_EVENT_TEMPLATES,
  WHATSAPP_TEMPLATE_NAMES,
  buildTemplateMessage,
  normalizeCampaignMessage,
  resolveTemplateForEvent,
  templateNameForEvent,
  templateParameterKeys,
  templateParametersFor,
  type ResolvedWhatsAppTemplate,
  type WhatsAppTemplateMessage,
  type WhatsAppTemplateName,
  type WhatsAppTemplateParameter,
} from "./templates";
export { registerWhatsAppChannel, registeredWhatsAppChannel } from "./register";
