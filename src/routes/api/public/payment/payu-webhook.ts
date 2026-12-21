// Phase 9.4 — PayU payment webhook endpoint.
//
// URL: POST /api/public/payment/payu-webhook
// Caller is PayU (no session). The server-side pipeline authenticates it via the
// merchant key + reverse hash before any state change. Accepts form-encoded
// (PayU default) or JSON bodies.

import { createFileRoute } from "@tanstack/react-router";

const MAX_BODY_BYTES = 64 * 1024;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return null;
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [
        k,
        v === null || v === undefined ? "" : String(v),
      ]),
    );
  }
  return Object.fromEntries(new URLSearchParams(raw).entries());
}

export const Route = createFileRoute("/api/public/payment/payu-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const declared = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
          return json(413, { result: "invalid_request" });
        }
        let body: Record<string, unknown> | null;
        try {
          body = await readBody(request);
        } catch {
          body = null;
        }
        if (!body) return json(400, { result: "invalid_request" });

        // Phase 11 — refund callbacks share this endpoint and route to the
        // refund domain; they never touch the payment pipeline.
        if (String(body["action"] ?? "").toLowerCase() === "refund") {
          const [{ getSupabaseAdmin }, refundMod] = await Promise.all([
            import("@/integrations/supabase/client.server"),
            import("@/services/payment/payuRefund.server"),
          ]);
          let admin;
          try {
            admin = getSupabaseAdmin();
          } catch {
            return json(503, { result: "not_configured" });
          }
          let result: import("@/services/payment/payuRefund.server").PayuRefundCallbackResult;
          try {
            result = await refundMod.processPayuRefundCallback(
              body,
              refundMod.createPayuRefundCallbackDeps(admin),
            );
          } catch {
            result = "error";
          }
          return json(refundMod.payuRefundCallbackHttpStatus(result), { result });
        }

        const [{ getSupabaseAdmin }, mod] = await Promise.all([
          import("@/integrations/supabase/client.server"),
          import("@/services/payment/payuWebhook.server"),
        ]);
        let supabase;
        try {
          supabase = getSupabaseAdmin();
        } catch {
          return json(503, { result: "not_configured" });
        }
        const out = await mod.processPayuWebhook(body, mod.createPayuWebhookDeps(supabase));
        return json(out.status, out.body);
      },
    },
  },
});
