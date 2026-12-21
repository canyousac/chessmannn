// Cashfree Phase 3 — the inbound webhook endpoint.
//
// URL: POST /api/public/payment/cashfree-webhook
//
// `/api/public/*` bypasses site authentication because the caller is Cashfree,
// not a signed-in user. The endpoint therefore authenticates the CALLER itself:
// `processCashfreeWebhook` refuses anything without a valid HMAC signature over
// the raw body, and no database write happens before that check passes.
//
// The route deliberately does almost nothing: it reads the raw body (never
// `request.json()`, which would destroy the exact bytes Cashfree signed),
// collects the headers, and hands both to the server-only orchestration.

import { createFileRoute } from "@tanstack/react-router";

import { CASHFREE_WEBHOOK_MAX_BODY_BYTES } from "@/lib/payment/cashfree/webhook";

function collectHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return headers;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/public/payment/cashfree-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Cheap guard before reading the body into memory.
        const declared = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(declared) && declared > CASHFREE_WEBHOOK_MAX_BODY_BYTES) {
          return json(413, { result: "unverified", reason: "body_too_large" });
        }

        let rawBody: string;
        try {
          rawBody = await request.text();
        } catch {
          return json(400, { result: "unverified", reason: "unreadable_body" });
        }

        // Imported lazily so the service role client and the server-only
        // orchestration never enter a client bundle.
        const [{ processCashfreeWebhook }, { getSupabaseAdmin }] = await Promise.all([
          import("@/services/payment/cashfreeWebhook.server"),
          import("@/integrations/supabase/client.server"),
        ]);

        let supabase;
        try {
          supabase = getSupabaseAdmin();
        } catch {
          // Distinct from a missing webhook secret so a 503 is diagnosable
          // without exposing any value.
          return json(503, { result: "not_configured", reason: "missing_service_role" });
        }

        const outcome = await processCashfreeWebhook({
          rawBody,
          headers: collectHeaders(request),
          supabase,
        });
        return json(outcome.status, outcome.body);
      },
    },
  },
});
