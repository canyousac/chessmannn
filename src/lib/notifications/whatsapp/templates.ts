// Phase 5.4 — the ONE place where notification events become Meta templates.
//
// Template bodies live in Meta (Business Manager). This module only maps an
// event name to a template identifier and converts the event payload into the
// ordered positional parameters that template expects. A template change is a
// change here and nowhere else: NotificationService, the dispatcher, the
// publishers and the outbox never learn a template exists.

import type { NotificationEvent } from "../events";
import type { NotificationRecipient } from "../types";
import { resolvePublicMediaUrl } from "./media";

/** Template identifiers registered in Meta. */
export const WHATSAPP_TEMPLATE_NAMES = [
  "registration_submitted",
  "payment_approved",
  "payment_rejected",
  "registration_confirmed",
  "registration_confirmed_v1",
  "payment_rejected_v2",
  "payment_reupload_requested_v2",
  "tournament_reminder",
  "round_pairings",
  "results_published",
  "certificate_ready",
  // Organizer bulk campaign (Notification Center → Send Message). IMAGE header
  // + one body variable carrying the organizer's own message.
  "chessmanager_custom_message_banner",
] as const;

export type WhatsAppTemplateName = (typeof WHATSAPP_TEMPLATE_NAMES)[number];

/**
 * Notification event behind the organizer's bulk WhatsApp campaign. It is a
 * normal registry event: the service, dispatcher, outbox and Notification
 * Center treat it exactly like any other notification.
 */
export const WHATSAPP_CAMPAIGN_EVENT = "campaign.whatsapp_message";

/** Body variable {{1}} of the campaign template. */
export const CAMPAIGN_MESSAGE_KEY = "custom_message";

/** Payload key holding the public banner URL used as the IMAGE header. */
export const CAMPAIGN_BANNER_KEY = "campaign_banner_url";

/**
 * The V2 template family. These are gated behind WHATSAPP_V2_TEMPLATES_ENABLED
 * (default false) because a template that is still "In review" in Meta cannot
 * be sent — Meta rejects the send and the player gets nothing.
 */
export const WHATSAPP_V2_TEMPLATE_NAMES = [
  "registration_confirmed_v1",
  "payment_rejected_v2",
  "payment_reupload_requested_v2",
] as const;

export type WhatsAppV2TemplateName = (typeof WHATSAPP_V2_TEMPLATE_NAMES)[number];

/**
 * The ONLY notification events WhatsApp may send while
 * WHATSAPP_V2_TEMPLATES_ENABLED is true — the three payment-decision flows.
 * Anything else (notably `registration.submitted`) is skipped on WhatsApp;
 * the event and its in-app notification are unaffected.
 */
export const V2_WHATSAPP_EVENTS: ReadonlySet<string> = new Set([
  "registration.confirmed",
  "payment.approved",
  "payment.rejected",
]);

/** event name -> Meta template identifier (V1 / production mapping). */
export const WHATSAPP_EVENT_TEMPLATES: Readonly<Record<string, WhatsAppTemplateName>> =
  Object.freeze({
    "registration.submitted": "registration_submitted",
    "registration.confirmed": "registration_confirmed",
    "payment.approved": "payment_approved",
    "payment.rejected": "payment_rejected",
    "tournament.reminder": "tournament_reminder",
    "round.pairings_published": "round_pairings",
    "results.published": "results_published",
    "certificate.ready": "certificate_ready",
    [WHATSAPP_CAMPAIGN_EVENT]: "chessmanager_custom_message_banner",
  });

/** Ordered payload keys used as body parameters, per template. */
const TEMPLATE_PARAMETERS: Readonly<Record<WhatsAppTemplateName, readonly string[]>> =
  Object.freeze({
    registration_submitted: ["full_name", "tournament_name", "tracking_url"],
    // Approved Meta template has exactly four body variables.
    registration_confirmed: ["full_name", "tournament_name", "registration_number", "tracking_url"],
    // V2: IMAGE header (event social preview image) + 6 body variables + a
    // dynamic "View Registration" URL button. The image is NOT a body variable.
    registration_confirmed_v1: [
      "full_name",
      "tournament_name",
      "registration_number",
      "event_date",
      "event_time",
      "venue",
    ],

    payment_approved: ["full_name", "tournament_name", "registration_number", "tracking_url"],
    // Approved Meta template has exactly four variables; the signature line is
    // part of the template body, so organization_name is NOT a parameter.
    payment_rejected: ["full_name", "tournament_name", "reason", "tracking_url"],
    // V2 rejection: the amount is the authoritative payment amount and the
    // reason is the organizer's rejection note. Button → status page.
    payment_rejected_v2: ["full_name", "tournament_name", "payment_amount", "rejection_reason"],
    // V2 re-upload request: its OWN template (V1 wrongly reused
    // payment_rejected). Button → registration page; the page resolves state.
    payment_reupload_requested_v2: [
      "full_name",
      "tournament_name",
      "payment_amount",
      "reupload_reason",
    ],

    tournament_reminder: ["full_name", "tournament_name", "starts_at"],
    round_pairings: ["full_name", "round_number", "board_number", "opponent_name"],
    results_published: ["full_name", "tournament_name", "rank"],
    certificate_ready: ["full_name", "tournament_name", "certificate_url"],
    // {{1}} = the organizer's complete custom message.
    chessmanager_custom_message_banner: [CAMPAIGN_MESSAGE_KEY],
  });

/** Ordered payload keys a template expects. Read-only introspection for the
 * Phase 5.7 template catalogue; nothing in the send path uses it. */
export function templateParameterKeys(template: WhatsAppTemplateName): readonly string[] {
  return TEMPLATE_PARAMETERS[template] ?? [];
}

/** A single positional Meta body parameter. */
export interface WhatsAppTemplateParameter {
  type: "text";
  text: string;
}

/** Header media parameter — Meta fetches the URL itself. */
export interface WhatsAppImageParameter {
  type: "image";
  image: { link: string };
}

export interface WhatsAppHeaderComponent {
  type: "header";
  parameters: readonly WhatsAppImageParameter[];
}

export interface WhatsAppBodyComponent {
  type: "body";
  parameters: readonly WhatsAppTemplateParameter[];
}

/** Dynamic URL button: the parameter is the suffix appended to the template URL. */
export interface WhatsAppButtonComponent {
  type: "button";
  sub_type: "url";
  index: string;
  parameters: readonly WhatsAppTemplateParameter[];
}

export type WhatsAppTemplateComponent =
  WhatsAppHeaderComponent | WhatsAppBodyComponent | WhatsAppButtonComponent;

/** The `template` object of a Meta Cloud API message request. */
export interface WhatsAppTemplateMessage {
  /** Meta template identifier actually sent (may be an override, e.g. hello_world). */
  name: string;
  language: { code: string };
  components: readonly WhatsAppTemplateComponent[];
}

/**
 * Templates that carry a dynamic IMAGE header. The value is the payload key
 * holding the public image URL — for `registration_confirmed_v1` that is the
 * event's own Social preview image (Events → Branding → Social preview image).
 */
const TEMPLATE_HEADER_IMAGE: Readonly<Partial<Record<WhatsAppTemplateName, string>>> =
  Object.freeze({
    registration_confirmed_v1: "event_social_image_url",
    // The organizer-uploaded campaign banner (public storage URL).
    chessmanager_custom_message_banner: CAMPAIGN_BANNER_KEY,
  });

/** Templates with a dynamic URL button; the value is the payload key it uses. */
const TEMPLATE_URL_BUTTON: Readonly<Partial<Record<WhatsAppTemplateName, string>>> = Object.freeze({
  registration_confirmed_v1: "tracking_url",
  // Status page: https://<host>/status/{{registration_token}}
  payment_rejected_v2: "tracking_url",
  // Registration page: https://<host>/register/{{token}}. Only the form token
  // is sent to Meta, even if the publisher's source URL has query parameters.
  payment_reupload_requested_v2: "tracking_url",
});

/**
 * Template sent instead when a required header image is unavailable. The
 * fallback is an approved, header-less template of the same event, so the
 * confirmation still reaches the player and no unrelated image is ever sent.
 */
const TEMPLATE_MEDIA_FALLBACK: Readonly<
  Partial<Record<WhatsAppTemplateName, WhatsAppTemplateName>>
> = Object.freeze({ registration_confirmed_v1: "registration_confirmed" });

/**
 * The V1 template each V2 template rolls back to. Used when V2 is disabled
 * (the default) and when a V2 template is not yet marked approved.
 */
export const V2_TEMPLATE_ROLLBACK: Readonly<Record<WhatsAppV2TemplateName, WhatsAppTemplateName>> =
  Object.freeze({
    registration_confirmed_v1: "registration_confirmed",
    payment_rejected_v2: "payment_rejected",
    // V1 (incorrectly) reused payment_rejected for a re-upload request; that
    // rollback behaviour is preserved exactly.
    payment_reupload_requested_v2: "payment_rejected",
  });

/** Payload key of the header image, or null when the template has no media header. */
export function templateHeaderImageKey(template: WhatsAppTemplateName): string | null {
  return TEMPLATE_HEADER_IMAGE[template] ?? null;
}

/** Payload key of the dynamic URL button, or null when the template has none. */
export function templateUrlButtonKey(template: WhatsAppTemplateName): string | null {
  return TEMPLATE_URL_BUTTON[template] ?? null;
}

/** The template an event maps to, or null when the event has none. */
export function templateNameForEvent(eventName: string): WhatsAppTemplateName | null {
  return WHATSAPP_EVENT_TEMPLATES[eventName] ?? null;
}

function isKnownTemplate(name: string): name is WhatsAppTemplateName {
  return (WHATSAPP_TEMPLATE_NAMES as readonly string[]).includes(name);
}

/** Which template a send should use, and which parameter shape it expects. */
export interface ResolvedWhatsAppTemplate {
  /** Template name sent to Meta. */
  name: string;
  /** Parameter mapping to apply, or null when the template takes no variables. */
  parameterShape: WhatsAppTemplateName | null;
  /** True when WHATSAPP_TEMPLATE_OVERRIDE replaced the production mapping. */
  overridden: boolean;
}

/** Per-send template selection switches (configuration only). */
export interface TemplateResolutionOptions {
  /** Legacy switch kept for compatibility: forces registration_confirmed_v1. */
  registrationConfirmedV2?: boolean;
  /** WHATSAPP_V2_TEMPLATES_ENABLED. Default false while Meta review is open. */
  v2TemplatesEnabled?: boolean;
  /**
   * Rollout guard: only these V2 templates may actually be sent. Defaults to
   * the full V2 family, so enabling the flag alone is enough once Meta has
   * approved all three. Narrow it to stage a partial rollout, or to keep an
   * unapproved template from being sent if the flag is turned on too early.
   */
  approvedV2Templates?: readonly string[];
}

/** Payload discriminator that separates a re-upload request from a rejection. */
export const REUPLOAD_DECISION_KIND = "reupload";

/**
 * Retired Meta template names still accepted in the approved-list env var, so a
 * stale WHATSAPP_V2_TEMPLATES_APPROVED value does not silently roll back.
 */
const V2_TEMPLATE_ALIASES: Readonly<Partial<Record<WhatsAppV2TemplateName, readonly string[]>>> =
  Object.freeze({ registration_confirmed_v1: ["registration_confirmed_v2"] });

function v2Allowed(template: WhatsAppV2TemplateName, options: TemplateResolutionOptions): boolean {
  const approved = options.approvedV2Templates ?? WHATSAPP_V2_TEMPLATE_NAMES;
  if (approved.includes(template)) return true;
  return (V2_TEMPLATE_ALIASES[template] ?? []).some((alias) => approved.includes(alias));
}

/** Applies the V2 rollout guard: an unapproved V2 template rolls back to V1. */
function selectV2(
  template: WhatsAppV2TemplateName,
  options: TemplateResolutionOptions,
): ResolvedWhatsAppTemplate {
  if (!v2Allowed(template, options)) {
    const rollback = V2_TEMPLATE_ROLLBACK[template];
    console.error("[WhatsApp] V2 template is not approved for sending; using V1", {
      template,
      rollbackTemplate: rollback,
    });
    return { name: rollback, parameterShape: rollback, overridden: false };
  }
  return { name: template, parameterShape: template, overridden: false };
}

/**
 * Resolves the outgoing template for an event.
 *
 * With no override this is the production mapping. With
 * `WHATSAPP_TEMPLATE_OVERRIDE` set, every event sends that template instead —
 * the notification event, payload and outbox records stay untouched, only the
 * outgoing Meta template changes. An override that is not one of the known
 * production templates (e.g. Meta's `hello_world`) is sent with no body
 * parameters, since such templates declare no variables.
 *
 * V2 selection is payload-aware: `payment.rejected` carries a `decision_kind`
 * discriminator so an organizer's "Request re-upload" reaches its own template
 * instead of the rejection one.
 */
export function resolveTemplateForEvent(
  eventName: string,
  templateOverride?: string | null,
  options: TemplateResolutionOptions = {},
  payload: Readonly<Record<string, unknown>> = {},
): ResolvedWhatsAppTemplate | null {
  // The bulk campaign owns its own approved template: it is neither part of
  // the V1/V2 event mapping nor subject to WHATSAPP_TEMPLATE_OVERRIDE, whose
  // substitute template has no IMAGE header and no {{1}} body variable.
  if (eventName === WHATSAPP_CAMPAIGN_EVENT) {
    return {
      name: "chessmanager_custom_message_banner",
      parameterShape: "chessmanager_custom_message_banner",
      overridden: false,
    };
  }

  const override = templateOverride?.trim();
  if (override) {
    return {
      name: override,
      parameterShape: isKnownTemplate(override) ? override : null,
      overridden: true,
    };
  }

  const mapped = templateNameForEvent(eventName);
  if (!mapped) return null;

  const v2 = options.v2TemplatesEnabled === true;

  if ((v2 || options.registrationConfirmedV2) && mapped === "registration_confirmed") {
    return selectV2("registration_confirmed_v1", options);
  }

  if (v2 && mapped === "payment_rejected") {
    return payload["decision_kind"] === REUPLOAD_DECISION_KIND
      ? selectV2("payment_reupload_requested_v2", options)
      : selectV2("payment_rejected_v2", options);
  }

  // V2 collapses "payment approved" + "registration confirmed" into the single
  // registration_confirmed_v1 message. When the same decision confirmed the
  // registration, the approval message is suppressed so the player gets ONE
  // WhatsApp message. An approval that did NOT confirm still notifies (V1).
  if (v2 && mapped === "payment_approved" && payload["registration_confirmed"] === true) {
    return null;
  }

  // V2 mode is a closed rollout: WhatsApp sends ONLY the payment-decision
  // flows (approve → registration_confirmed_v1, reject → payment_rejected_v2,
  // re-upload → payment_reupload_requested_v2, plus the V1 approval fallback
  // for an approval that did not confirm). Every other event —
  // `registration.submitted` included — is skipped on WhatsApp; its in-app
  // notification and the event itself are untouched. This gate can only
  // suppress, never enable, so no non-payment event can start sending.
  if (v2 && !V2_WHATSAPP_EVENTS.has(eventName)) return null;

  return { name: mapped, parameterShape: mapped, overridden: false };
}

function stringify(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/** Meta rejects empty positional parameters; keep a stable placeholder. */
const EMPTY_PLACEHOLDER = "-";

/**
 * Normalizes the organizer's campaign message into a Meta-safe single-line
 * body parameter. Meta (#132018) rejects template parameters containing
 * newlines, carriage returns, tabs or long runs of spaces, so every
 * whitespace run collapses to one normal space. Punctuation, emoji and URLs
 * are untouched; the organizer still composes multi-line text in the UI.
 */
export function normalizeCampaignMessage(message: string): string {
  return message.replace(/\s+/g, " ").trim();
}

/**
 * Final safety check on the normalized {{1}} parameter, run immediately
 * before the template is constructed. Never logs the message content.
 */
function assertMetaSafeParameter(value: string): void {
  if (/[\n\r\t]/.test(value) || / {5,}/.test(value)) {
    console.error("[WhatsApp] campaign parameter failed normalization check", {
      length: value.length,
    });
  }
}

/**
 * Converts an event payload into the ordered parameters of its template.
 * The recipient name is a fallback for `full_name` so a template never renders
 * an empty greeting.
 */
export function templateParametersFor(
  template: WhatsAppTemplateName,
  payload: Readonly<Record<string, unknown>>,
  recipient?: NotificationRecipient,
): readonly WhatsAppTemplateParameter[] {
  return (TEMPLATE_PARAMETERS[template] ?? []).map((key) => {
    let value = stringify(payload[key]);
    if (!value && key === "full_name") value = stringify(recipient?.name);
    if (key === CAMPAIGN_MESSAGE_KEY) {
      value = normalizeCampaignMessage(value);
      assertMetaSafeParameter(value);
    }
    return { type: "text" as const, text: value || EMPTY_PLACEHOLDER };
  });
}

/**
 * Dynamic URL-button parameter. Meta replaces `{{1}}` in its configured URL
 * with this value, so only the final path token is sent. Query strings and
 * fragments belong to the application's source URL and must never reach Meta.
 *
 * The value must never carry a Meta template placeholder such as `{{1}}`: that
 * placeholder lives in the approved template and is replaced by this value. If
 * one ever leaks into a link (raw or percent-encoded as `%7B%7B1%7D%7D`) it is
 * stripped here, otherwise the player receives `/status/%7B%7B1%7D%7D<token>`.
 */
const TEMPLATE_PLACEHOLDER = /(\{\{\s*\d+\s*\}\})|(%7B%7B\s*\d+\s*%7D%7D)/gi;

function stripTemplatePlaceholders(value: string): string {
  return value.replace(TEMPLATE_PLACEHOLDER, "");
}

export function urlButtonSuffix(value: unknown): string | null {
  const raw = stripTemplatePlaceholders(stringify(value).trim());
  if (!raw) return null;

  let token: string;
  try {
    const url = new URL(raw);
    const segments = url.pathname.split("/").filter(Boolean);
    token = segments[segments.length - 1] ?? "";
  } catch {
    token = raw.split(/[?#]/, 1)[0]?.split("/").filter(Boolean).at(-1) ?? "";
  }

  const cleanToken = stripTemplatePlaceholders(token).trim();
  return cleanToken || null;
}

/**
 * Builds the full Meta template object for one event and recipient.
 * `templateOverride` (from WHATSAPP_TEMPLATE_OVERRIDE) forces the outgoing
 * template without changing the event itself.
 */
export function buildTemplateMessage(
  event: NotificationEvent,
  recipient: NotificationRecipient,
  languageCode: string,
  templateOverride?: string | null,
  options: TemplateResolutionOptions = {},
): WhatsAppTemplateMessage | null {
  const resolved = resolveTemplateForEvent(event.name, templateOverride, options, event.payload);
  if (!resolved) return null;

  let shape = resolved.parameterShape;
  let name = resolved.name;

  // A media-header template needs a publicly fetchable image. Without one we
  // degrade to the approved header-less template instead of sending a
  // substitute image, and record why.
  let headerImage: string | null = null;
  const headerKey = shape ? templateHeaderImageKey(shape) : null;
  if (shape && headerKey) {
    const verdict = resolvePublicMediaUrl(event.payload[headerKey]);
    if (verdict.url) {
      headerImage = verdict.url;
    } else {
      const fallback = TEMPLATE_MEDIA_FALLBACK[shape];
      console.error("[WhatsApp] header image unavailable for template", {
        event: event.name,
        template: name,
        payloadKey: headerKey,
        reason: verdict.reason,
        fallbackTemplate: fallback ?? null,
        hint: "Set Events → Branding → Social preview image for this event.",
      });
      if (!fallback) return null;
      shape = fallback;
      name = fallback;
    }
  }

  const components: WhatsAppTemplateComponent[] = [];
  if (headerImage) {
    components.push({
      type: "header",
      parameters: [{ type: "image", image: { link: headerImage } }],
    });
  }

  const parameters = shape ? templateParametersFor(shape, event.payload, recipient) : [];
  if (parameters.length > 0) components.push({ type: "body", parameters });

  const buttonKey = shape ? templateUrlButtonKey(shape) : null;
  if (buttonKey) {
    const suffix = urlButtonSuffix(event.payload[buttonKey]);
    if (suffix) {
      components.push({
        type: "button",
        sub_type: "url",
        index: "0",
        parameters: [{ type: "text", text: suffix }],
      });
    }
  }

  return { name, language: { code: languageCode }, components };
}
