// Phase 5.1 — notification foundation (event-driven, provider agnostic).
//
// Application Event -> Notification Service -> Notification Event ->
// Channel Router -> Delivery Providers (future) -> Delivery Log.
//
// Pure TypeScript: no React, no Supabase, no server functions, no I/O.
// Nothing is delivered in this phase; there are no channel implementations.

export {
  NOTIFICATION_CHANNEL_IDS,
  NotificationError,
  isNotificationChannelId,
  type NotificationChannelId,
  type NotificationEventName,
  type NotificationPayload,
  type NotificationPriority,
  type NotificationRecipient,
  type NotificationScope,
} from "./types";

export {
  BUILT_IN_NOTIFICATION_EVENTS,
  NotificationEventRegistry,
  createDefaultEventRegistry,
  type NotificationEvent,
  type NotificationEventDefinition,
  type NotificationEventInput,
} from "./events";

export {
  DefaultChannelRouter,
  NotificationChannelRegistry,
  type ChannelRouter,
  type ChannelSendResult,
  type NotificationChannel,
} from "./channels";

export {
  InMemoryDeliveryLog,
  toEventRecord,
  type DeliveryStatus,
  type NotificationDeliveryLog,
  type NotificationDeliveryRecord,
  type NotificationEventRecord,
} from "./delivery";

export { NotificationDispatcher, type DispatchResult, type DispatcherOptions } from "./dispatcher";

export {
  NotificationService,
  type NotificationServiceOptions,
  type PublishResult,
} from "./service";

export {
  SupabaseNotificationDeliveryLog,
  type NotificationRpcClient,
  type SupabaseNotificationDeliveryLogOptions,
} from "./supabaseDeliveryLog";

export { createDefaultDeliveryLog, createDefaultNotificationRpcClient } from "./defaultLog";

export {
  createNotificationService,
  createSupabaseNotificationService,
  getNotificationService,
  setNotificationChannelSettingsProviderFactory,
  setNotificationDeliveryLogFactory,
  useSupabaseNotificationOutbox,
  registerNotificationChannel,
  registerNotificationEvent,
  setNotificationService,
} from "./container";

export {
  formatNotificationAmount,
  publishNotificationSafely,
  publishPaymentApproved,
  publishPaymentRejected,
  publishPaymentReuploadRequested,
  publishRegistrationConfirmed,
  publishRegistrationSubmitted,
  registrantRecipient,
  type PaymentApprovedEvent,
  type PaymentRejectedEvent,
  type PublishOptions,
  type PublishOutcome,
  type RegistrationConfirmedEvent,
  type RegistrationSubmittedEvent,
} from "./publishers";

export { createDefaultChannels } from "./defaultChannels";

export {
  AllowAllChannelSettingsProvider,
  DEFAULT_CHANNEL_SETTINGS,
  StaticChannelSettingsProvider,
  SupabaseChannelSettingsProvider,
  createDefaultChannelSettingsProvider,
  toChannelSettings,
  type ChannelSettingsProvider,
  type OrganizationChannelSettings,
  type SupabaseChannelSettingsProviderOptions,
} from "./channelSettings";

export {
  WHATSAPP_EVENT_TEMPLATES,
  WHATSAPP_REQUIRED_ENV_VARS,
  WHATSAPP_TEMPLATE_NAMES,
  WhatsAppCloudClient,
  WhatsAppNotificationChannel,
  buildTemplateMessage,
  normalizeWhatsAppNumber,
  registerWhatsAppChannel,
  registeredWhatsAppChannel,
  resolveTemplateForEvent,
  resolveWhatsAppConfig,
  templateNameForEvent,
  templateParametersFor,
  whatsAppMessagesEndpoint,
  type FetchLike,
  type WhatsAppChannelOptions,
  type WhatsAppConfig,
  type WhatsAppConfigResult,
  type ResolvedWhatsAppTemplate,
  type WhatsAppSendOutcome,
  type WhatsAppTemplateMessage,
  type WhatsAppTemplateName,
  type WhatsAppTemplateParameter,
} from "./whatsapp";
