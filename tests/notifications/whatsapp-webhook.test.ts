// Phase 5.8 — WhatsApp delivery-status webhook: verification, signature,
// status parsing, idempotency. Pure unit tests; nothing touches the network.

import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  computeWhatsAppSignature,
  parseWhatsAppStatusUpdates,
  parseWhatsAppWebhookBody,
  resolveWhatsAppVerifyToken,
  verifyWhatsAppSignature,
  verifyWhatsAppSubscription,
} from "@/lib/notifications/whatsapp/webhook";
import { recordWhatsAppStatuses } from "@/services/notifications/whatsappWebhook.server";

const SECRET = "app-secret-for-tests";
const TOKEN = "verify-token-for-tests";
const WAMID = "wamid.HBgMOTE5MzkxOTkzOTc1FQIAERgSNzFCRDg5NURFMjEzQzg4NDRGAA==";

function body(statuses: unknown[], field = "messages"): string {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "waba-1",
        changes: [{ field, value: { messaging_product: "whatsapp", statuses } }],
      },
    ],
  });
}

function parse(raw: string) {
  return parseWhatsAppStatusUpdates(parseWhatsAppWebhookBody(raw));
}

describe("GET verification", () => {
  it("returns the challenge for a valid handshake", () => {
    const result = verifyWhatsAppSubscription({
      mode: "subscribe",
      token: TOKEN,
      challenge: "1158201444",
      verifyToken: TOKEN,
    });
    expect(result).toEqual({ ok: true, challenge: "1158201444", reason: "ok" });
  });

  it("rejects a wrong token, a wrong mode and a missing configuration", () => {
    const base = { mode: "subscribe", challenge: "x", verifyToken: TOKEN };
    expect(verifyWhatsAppSubscription({ ...base, token: "nope" }).reason).toBe("invalid_token");
    expect(verifyWhatsAppSubscription({ ...base, token: TOKEN, mode: "unsubscribe" }).reason).toBe(
      "invalid_mode",
    );
    expect(verifyWhatsAppSubscription({ ...base, token: TOKEN, verifyToken: null }).reason).toBe(
      "not_configured",
    );
    expect(verifyWhatsAppSubscription({ ...base, token: TOKEN, challenge: null }).reason).toBe(
      "missing_challenge",
    );
  });

  it("reads the dedicated verify-token variable, not the app secret", () => {
    expect(resolveWhatsAppVerifyToken({ WHATSAPP_WEBHOOK_VERIFY_TOKEN: " t " })).toBe("t");
    expect(resolveWhatsAppVerifyToken({ WHATSAPP_APP_SECRET: SECRET })).toBeNull();
  });
});

describe("POST signature", () => {
  it("accepts a correctly signed body", () => {
    const raw = body([]);
    const signature = `sha256=${createHmac("sha256", SECRET).update(raw).digest("hex")}`;
    expect(computeWhatsAppSignature(raw, SECRET)).toBe(signature);
    expect(verifyWhatsAppSignature({ rawBody: raw, signature, appSecret: SECRET })).toEqual({
      valid: true,
      reason: null,
    });
  });

  it("rejects a tampered body, a missing header and a missing secret", () => {
    const raw = body([]);
    const signature = computeWhatsAppSignature(raw, SECRET);
    expect(
      verifyWhatsAppSignature({ rawBody: `${raw} `, signature, appSecret: SECRET }).reason,
    ).toBe("invalid_signature");
    expect(
      verifyWhatsAppSignature({ rawBody: raw, signature: null, appSecret: SECRET }).reason,
    ).toBe("missing_signature");
    expect(verifyWhatsAppSignature({ rawBody: raw, signature, appSecret: null }).reason).toBe(
      "not_configured",
    );
  });
});

describe("status parsing", () => {
  it("parses sent, delivered and read", () => {
    for (const status of ["sent", "delivered", "read"] as const) {
      const [update] = parse(
        body([
          {
            id: WAMID,
            status,
            timestamp: "1756900000",
            recipient_id: "919391993975",
            conversation: { id: "conv-1" },
            pricing: { category: "marketing" },
          },
        ]),
      );
      expect(update).toMatchObject({
        wamid: WAMID,
        status,
        recipientId: "919391993975",
        conversationId: "conv-1",
        pricingCategory: "marketing",
        errorCode: null,
      });
      expect(update.statusAt).toBe(new Date(1756900000 * 1000).toISOString());
    }
  });

  it("captures the Meta error on a failed status", () => {
    const [update] = parse(
      body([
        {
          id: WAMID,
          status: "failed",
          timestamp: "1756900001",
          recipient_id: "919391993975",
          errors: [
            {
              code: 131049,
              title: "Message not delivered to maintain healthy ecosystem engagement.",
              message: "This message was not delivered.",
              error_data: { details: "Meta chose not to deliver this marketing message." },
            },
          ],
        },
      ]),
    );
    expect(update).toMatchObject({
      status: "failed",
      errorCode: 131049,
      errorTitle: "Message not delivered to maintain healthy ecosystem engagement.",
      errorMessage: "This message was not delivered.",
      errorDetails: "Meta chose not to deliver this marketing message.",
    });
  });

  it("ignores unrelated and malformed payloads", () => {
    expect(parse(body([], "message_template_status_update"))).toEqual([]);
    expect(
      parse(
        JSON.stringify({
          object: "whatsapp_business_account",
          entry: [{ changes: [{ field: "messages", value: { messages: [{ id: "m" }] } }] }],
        }),
      ),
    ).toEqual([]);
    expect(parse("{not json")).toEqual([]);
    expect(parseWhatsAppStatusUpdates(null)).toEqual([]);
    expect(
      parse(body([{ id: WAMID }, { status: "sent" }, { id: WAMID, status: "weird" }])),
    ).toEqual([]);
  });
});

describe("persistence", () => {
  function fakeClient(rows = new Map<string, boolean>()) {
    const calls: Record<string, unknown>[] = [];
    return {
      calls,
      rpc(fn: string, params: Record<string, unknown>) {
        calls.push({ fn, ...params });
        const key = `${String(params["_wamid"])}|${String(params["_provider_status"])}`;
        const seen = rows.has(key);
        rows.set(key, true);
        return Promise.resolve({
          data: { id: "row-1", inserted: !seen, delivery_id: "delivery-1" },
          error: null,
        });
      },
    };
  }

  it("records a status correlated on the exact WAMID", async () => {
    const client = fakeClient();
    const updates = parse(
      body([{ id: WAMID, status: "delivered", timestamp: "1756900000", recipient_id: "91939" }]),
    );
    const result = await recordWhatsAppStatuses(client, updates);
    expect(result).toMatchObject({ received: 1, failures: 0 });
    expect(result.recorded[0]).toEqual({
      wamid: WAMID,
      status: "delivered",
      inserted: true,
      correlated: true,
    });
    expect(client.calls[0]).toMatchObject({
      fn: "whatsapp_record_delivery_status",
      _wamid: WAMID,
      _provider_status: "delivered",
    });
  });

  it("is idempotent across a duplicate Meta redelivery", async () => {
    const rows = new Map<string, boolean>();
    const client = fakeClient(rows);
    const updates = parse(body([{ id: WAMID, status: "delivered", timestamp: "1756900000" }]));
    await recordWhatsAppStatuses(client, updates);
    const second = await recordWhatsAppStatuses(client, updates);
    expect(second.recorded[0]?.inserted).toBe(false);
    expect(rows.size).toBe(1);
  });

  it("never throws when storage fails", async () => {
    const client = {
      rpc: () => Promise.resolve({ data: null, error: { message: "boom" } }),
    };
    const updates = parse(body([{ id: WAMID, status: "failed", timestamp: "1756900000" }]));
    await expect(recordWhatsAppStatuses(client, updates)).resolves.toMatchObject({
      received: 1,
      failures: 1,
    });
  });
});
