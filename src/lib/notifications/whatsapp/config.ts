// Phase 5.4 — WhatsApp Cloud API configuration.
//
// Configuration comes from environment variables ONLY. Nothing is hardcoded and
// no credential ever reaches the browser bundle: every reader below runs inside
// the provider, which is only constructed on the server.

/** Fully validated WhatsApp Cloud API configuration. */
export interface WhatsAppConfig {
  appId: string;
  appSecret: string;
  wabaId: string;
  phoneNumberId: string;
  accessToken: string;
  /** Graph API version, e.g. "v23.0". Overridable per environment. */
  apiVersion: string;
  /** Default template language, e.g. "en_US". */
  defaultLanguage: string;
  /** Graph API base, exposed so tests can point at a stub. */
  baseUrl: string;
  /**
   * Development/staging escape hatch: when set, EVERY outgoing WhatsApp message
   * uses this Meta template instead of the production mapping. Configuration
   * only — unset it and the production mapping is restored with no code change.
   */
  templateOverride?: string | null;
  /**
   * WHATSAPP_V2_TEMPLATES_ENABLED — the single V2 rollout switch. Default
   * FALSE: the V2 templates are still "In review" in Meta and must not be
   * sent. When false every event keeps its V1 template and V1 behaviour.
   */
  v2TemplatesEnabled: boolean;
  /**
   * Rollout guard (WHATSAPP_V2_TEMPLATES_APPROVED). Empty means "all three V2
   * templates", so after Meta approval only the flag above has to change.
   * Set it to stage a partial rollout; a V2 template missing from the list
   * rolls back to its V1 template instead of being sent while In review.
   */
  approvedV2Templates: readonly string[];
  /**
   * Legacy switch (WHATSAPP_REGISTRATION_CONFIRMED_V2). Now defaults to FALSE
   * and only forces `registration_confirmed_v1` when explicitly set to true.
   */
  registrationConfirmedV2: boolean;
}

export interface WhatsAppConfigResult {
  config: WhatsAppConfig | null;
  /** Names of the required variables that were missing or blank. */
  missing: readonly string[];
}

export const WHATSAPP_REQUIRED_ENV_VARS = [
  "WHATSAPP_APP_ID",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_WABA_ID",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_ACCESS_TOKEN",
] as const;

export type WhatsAppEnv = Record<string, string | undefined>;

function processEnv(): WhatsAppEnv {
  if (typeof process !== "undefined" && process.env) return process.env as WhatsAppEnv;
  return {};
}

function read(env: WhatsAppEnv, name: string): string {
  return (env[name] ?? "").trim();
}

/** Opt-in booleans: anything other than an explicit truthy value is false. */
function readFlag(env: WhatsAppEnv, name: string): boolean {
  const value = read(env, name).toLowerCase();
  return value === "true" || value === "1" || value === "yes" || value === "on";
}

function readList(env: WhatsAppEnv, name: string): readonly string[] {
  return read(env, name)
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
}

/**
 * Resolves configuration from the environment. Never throws: a missing
 * configuration yields `config: null` plus the list of missing variables, so
 * the provider can degrade to "unavailable" instead of breaking a workflow.
 */
export function resolveWhatsAppConfig(env: WhatsAppEnv = processEnv()): WhatsAppConfigResult {
  const missing = WHATSAPP_REQUIRED_ENV_VARS.filter((name) => read(env, name) === "");
  if (missing.length > 0) return { config: null, missing };

  return {
    missing: [],
    config: {
      appId: read(env, "WHATSAPP_APP_ID"),
      appSecret: read(env, "WHATSAPP_APP_SECRET"),
      wabaId: read(env, "WHATSAPP_WABA_ID"),
      phoneNumberId: read(env, "WHATSAPP_PHONE_NUMBER_ID"),
      accessToken: read(env, "WHATSAPP_ACCESS_TOKEN"),
      apiVersion: read(env, "WHATSAPP_API_VERSION") || "v23.0",
      defaultLanguage: read(env, "WHATSAPP_TEMPLATE_LANGUAGE") || "en_US",
      baseUrl: read(env, "WHATSAPP_API_BASE_URL") || "https://graph.facebook.com",
      templateOverride: read(env, "WHATSAPP_TEMPLATE_OVERRIDE") || null,
      // Default false — the V2 templates are In review at Meta.
      v2TemplatesEnabled: readFlag(env, "WHATSAPP_V2_TEMPLATES_ENABLED"),
      approvedV2Templates: readList(env, "WHATSAPP_V2_TEMPLATES_APPROVED"),
      registrationConfirmedV2: readFlag(env, "WHATSAPP_REGISTRATION_CONFIRMED_V2"),
    },
  };
}

/** `POST {base}/{version}/{phoneNumberId}/messages` — the only endpoint used. */
export function whatsAppMessagesEndpoint(config: WhatsAppConfig): string {
  return `${config.baseUrl.replace(/\/+$/, "")}/${config.apiVersion}/${config.phoneNumberId}/messages`;
}

/**
 * Normalizes a phone number to the digits-only E.164 form Meta expects.
 * Returns null when the value cannot be a WhatsApp address.
 */
export function normalizeWhatsAppNumber(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}
