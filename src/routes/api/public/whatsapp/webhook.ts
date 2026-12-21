// Phase 5.8 — WhatsApp Cloud API delivery-status webhook (diagnostic only).
//
// URL: /api/public/whatsapp/webhook
//   GET  — Meta subscription handshake (hub.mode / hub.verify_token / hub.challenge)
//   POST — status callbacks, authenticated by X-Hub-Signature-256 over the RAW body
//
// `/api/public/*` bypasses site auth because the caller is Meta, not a user;
// the handler authenticates the caller itself. Nothing here sends a message,
// touches a template, or changes an existing notification row.
//
// Logging discipline: no secrets, no tokens, no message bodies, no media URLs,
// no full WAMIDs and no recipient numbers are ever logged.

import { createFileRoute } from "@tanstack/react-router";

import { WHATSAPP_WEBHOOK_MAX_BODY_BYTES } from "@/lib/notifications/whatsapp/webhook";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/public/whatsapp/webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { resolveWhatsAppVerifyToken, verifyWhatsAppSubscription } =
          await import("@/lib/notifications/whatsapp/webhook");
        const url = new URL(request.url);
        const result = verifyWhatsAppSubscription({
          mode: url.searchParams.get("hub.mode"),
          token: url.searchParams.get("hub.verify_token"),
          challenge: url.searchParams.get("hub.challenge"),
          verifyToken: resolveWhatsAppVerifyToken(),
        });

        if (!result.ok || result.challenge === null) {
          const status = result.reason === "not_configured" ? 503 : 403;
          return json(status, { result: "unverified", reason: result.reason });
        }

        // Meta expects the raw challenge string as the body.
        return new Response(result.challenge, {
          status: 200,
          headers: { "content-type": "text/plain", "cache-control": "no-store" },
        });
      },

      POST: async ({ request }) => {
        const declared = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(declared) && declared > WHATSAPP_WEBHOOK_MAX_BODY_BYTES) {
          return json(413, { result: "unverified", reason: "body_too_large" });
        }

        let rawBody: string;
        try {
          rawBody = await request.text();
        } catch {
          return json(400, { result: "unverified", reason: "unreadable_body" });
        }

        const {
          WHATSAPP_SIGNATURE_HEADER,
          parseWhatsAppStatusUpdates,
          parseWhatsAppWebhookBody,
          resolveWhatsAppAppSecret,
          verifyWhatsAppSignature,
        } = await import("@/lib/notifications/whatsapp/webhook");

        const check = verifyWhatsAppSignature({
          rawBody,
          signature: request.headers.get(WHATSAPP_SIGNATURE_HEADER),
          appSecret: resolveWhatsAppAppSecret(),
        });
        if (!check.valid) {
          const status = check.reason === "not_configured" ? 503 : 401;
          return json(status, { result: "unverified", reason: check.reason });
        }

        const payload = parseWhatsAppWebhookBody(rawBody);
        if (payload === null) {
          // Signature was valid, so ACK and drop: retrying cannot help.
          return json(200, { result: "ignored", reason: "malformed_payload" });
        }

        const updates = parseWhatsAppStatusUpdates(payload);

        // Inbound messages ride the SAME webhook: no second endpoint.
        const { detectOptOuts, parseWhatsAppInboundMessages } =
          await import("@/lib/notifications/whatsapp/optOut");
        const inbound = parseWhatsAppInboundMessages(payload);
        if (inbound.length > 0) {
          console.info("[WhatsApp webhook] inbound messages received", { count: inbound.length });
        }
        const optOuts = detectOptOuts(inbound);

        if (updates.length === 0 && optOuts.length === 0) {
          return json(200, { result: "ignored", reason: "no_statuses" });
        }

        const [{ recordWhatsAppStatuses }, { recordWhatsAppOptOuts }, { getSupabaseAdmin }] =
          await Promise.all([
            import("@/services/notifications/whatsappWebhook.server"),
            import("@/services/notifications/whatsappOptOut.server"),
            import("@/integrations/supabase/client.server"),
          ]);

        let supabase;
        try {
          supabase = getSupabaseAdmin();
        } catch {
          return json(503, { result: "not_configured", reason: "missing_service_role" });
        }

        const outcome =
          updates.length > 0
            ? await recordWhatsAppStatuses(supabase, updates)
            : { received: 0, recorded: [], failures: 0 };
        const optOutOutcome =
          optOuts.length > 0
            ? await recordWhatsAppOptOuts(supabase, optOuts)
            : { detected: 0, recorded: 0, failures: 0 };

        return json(200, {
          result: "ok",
          received: outcome.received,
          recorded: outcome.recorded.length,
          failures: outcome.failures,
          optOutsDetected: optOutOutcome.detected,
          optOutsRecorded: optOutOutcome.recorded,
        });
      },
    },
  },
});
