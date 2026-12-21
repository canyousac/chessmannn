// WhatsApp opt-out detection — pure, dependency-free, server-safe.
//
// Scope: recognise an explicit opt-out command in an INBOUND WhatsApp text
// message and expose the keyword list. Nothing here sends, stores or changes
// any existing notification behaviour.

import { normalizeCampaignPhoneNumber } from "./phone";

/** Explicit opt-out commands. Exact match only — no fuzzy matching. */
export const WHATSAPP_OPT_OUT_KEYWORDS = ["stop", "unsubscribe", "cancel", "remove"] as const;

export type WhatsAppOptOutKeyword = (typeof WHATSAPP_OPT_OUT_KEYWORDS)[number];

/** Trim, collapse whitespace runs, lowercase. */
export function normalizeInboundText(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Returns the matched keyword when the WHOLE message is an opt-out command,
 * otherwise null. "please stop sending" is NOT an opt-out at this stage.
 */
export function matchOptOutKeyword(raw: string | null | undefined): WhatsAppOptOutKeyword | null {
  const text = normalizeInboundText(raw)
    .replace(/[.!]+$/, "")
    .trim();
  const hit = WHATSAPP_OPT_OUT_KEYWORDS.find((keyword) => keyword === text);
  return hit ?? null;
}

export interface WhatsAppInboundMessage {
  /** Business number that RECEIVED the message (metadata.phone_number_id). */
  phoneNumberId: string;
  /** Sender, normalized to digits-only international form. */
  from: string;
  /** Inbound message type, e.g. "text". */
  type: string;
  /** Raw text body, or null for non-text messages. */
  text: string | null;
  messageId: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function normalizeContact(raw: string): string | null {
  return normalizeCampaignPhoneNumber(raw) ?? (/^\d{8,15}$/.test(raw) ? raw : null);
}

/**
 * Extracts inbound messages[] entries from a webhook body. Tolerant by design:
 * status callbacks, template updates and malformed payloads yield an empty
 * list rather than an error.
 */
export function parseWhatsAppInboundMessages(payload: unknown): WhatsAppInboundMessage[] {
  const root = asRecord(payload);
  if (!root) return [];
  const messages: WhatsAppInboundMessage[] = [];

  for (const entryRaw of asArray(root["entry"])) {
    const entry = asRecord(entryRaw);
    if (!entry) continue;
    for (const changeRaw of asArray(entry["changes"])) {
      const change = asRecord(changeRaw);
      if (!change) continue;
      if (str(change["field"]) !== null && change["field"] !== "messages") continue;
      const value = asRecord(change["value"]);
      if (!value) continue;
      const metadata = asRecord(value["metadata"]);
      const phoneNumberId = metadata ? str(metadata["phone_number_id"]) : null;
      if (!phoneNumberId) continue;

      for (const messageRaw of asArray(value["messages"])) {
        const message = asRecord(messageRaw);
        if (!message) continue;
        const fromRaw = str(message["from"]);
        const from = fromRaw ? normalizeContact(fromRaw) : null;
        if (!from) continue;
        const body = asRecord(message["text"]);
        messages.push({
          phoneNumberId,
          from,
          type: str(message["type"]) ?? "unknown",
          text: body ? str(body["body"]) : null,
          messageId: str(message["id"]),
        });
      }
    }
  }

  return messages;
}

export interface DetectedOptOut {
  phoneNumberId: string;
  contactPhoneNumber: string;
  matchedKeyword: WhatsAppOptOutKeyword;
  /** Normalized command text; no other message content is retained. */
  messageText: string;
}

/** Filters inbound messages down to explicit opt-out commands. */
export function detectOptOuts(messages: readonly WhatsAppInboundMessage[]): DetectedOptOut[] {
  const detected: DetectedOptOut[] = [];
  for (const message of messages) {
    if (message.type !== "text") continue;
    const keyword = matchOptOutKeyword(message.text);
    if (!keyword) continue;
    detected.push({
      phoneNumberId: message.phoneNumberId,
      contactPhoneNumber: message.from,
      matchedKeyword: keyword,
      messageText: normalizeInboundText(message.text),
    });
  }
  return detected;
}
