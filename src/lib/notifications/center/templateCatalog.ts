// Phase 5.7 — read-only template catalogue for the Notification Center.
//
// Pure data derived from the existing channel modules: the WhatsApp template
// map (Phase 5.4) and the in-app presentation map (Phase 5.5). Nothing here is
// used by the send path; it exists so organizers can see which template a
// channel uses, which variables it interpolates and what it renders like.

import { IN_APP_EVENT_CONTENT } from "../inApp/presentation";
import {
  WHATSAPP_EVENT_TEMPLATES,
  templateParameterKeys,
  type WhatsAppTemplateName,
} from "../whatsapp/templates";
import type { NotificationChannelId } from "../types";

export type TemplateStatus = "active" | "planned";

export interface NotificationTemplateInfo {
  id: string;
  eventName: string;
  channel: NotificationChannelId;
  name: string;
  status: TemplateStatus;
  variables: readonly string[];
  preview: string;
  /** Present for in-app templates only. */
  title?: string;
}

/** Sample payload used to render every preview. */
export const TEMPLATE_PREVIEW_PAYLOAD: Readonly<Record<string, unknown>> = Object.freeze({
  full_name: "Ananya Rao",
  player_name: "Ananya Rao",
  tournament_name: "Summer Rapid Open",
  organization_name: "Unpuzzle Club",
  registration_number: "SRO-0042",
  reason: "Payment screenshot was unreadable",
  tracking_url: "https://example.org/status/abc123",
  amount: "500",
  currency: "INR",
});

const EVENT_LABELS: Readonly<Record<string, string>> = Object.freeze({
  "registration.submitted": "Registration submitted",
  "registration.confirmed": "Registration confirmed",
  "payment.approved": "Payment approved",
  "payment.rejected": "Payment re-upload requested",
  "tournament.reminder": "Tournament reminder",
  "round.pairings_published": "Round pairings published",
  "results.published": "Results published",
  "certificate.ready": "Certificate ready",
});

export function notificationEventLabel(eventName: string): string {
  return EVENT_LABELS[eventName] ?? eventName;
}

function whatsappPreview(template: WhatsAppTemplateName): string {
  const values = templateParameterKeys(template).map((key, index) => {
    const value = TEMPLATE_PREVIEW_PAYLOAD[key];
    return `{{${index + 1}}} = ${value === undefined ? "—" : String(value)}`;
  });
  return values.length > 0 ? values.join("\n") : "This template takes no variables.";
}

/** Every template the system can render today, plus declared future channels. */
export function notificationTemplateCatalog(): readonly NotificationTemplateInfo[] {
  const items: NotificationTemplateInfo[] = [];

  for (const [eventName, template] of Object.entries(WHATSAPP_EVENT_TEMPLATES)) {
    items.push({
      id: `whatsapp:${eventName}`,
      eventName,
      channel: "whatsapp",
      name: template,
      status: "active",
      variables: templateParameterKeys(template),
      preview: whatsappPreview(template),
    });
  }

  for (const [eventName, build] of Object.entries(IN_APP_EVENT_CONTENT)) {
    const content = build({ ...TEMPLATE_PREVIEW_PAYLOAD });
    if (!content) continue;
    items.push({
      id: `in_app:${eventName}`,
      eventName,
      channel: "in_app",
      name: `in_app.${eventName}`,
      status: "active",
      variables: ["player_name", "tournament_name", "registration_number", "reason"],
      title: content.title,
      preview: content.body,
    });
  }

  for (const eventName of [
    "registration.submitted",
    "payment.approved",
    "registration.confirmed",
  ]) {
    items.push({
      id: `email:${eventName}`,
      eventName,
      channel: "email",
      name: `email.${eventName}`,
      status: "planned",
      variables: ["full_name", "tournament_name", "tracking_url"],
      preview: "Email templates arrive with the self-hosted email provider (Phase 5.6).",
    });
  }

  return items.sort(
    (a, b) => a.eventName.localeCompare(b.eventName) || a.channel.localeCompare(b.channel),
  );
}
