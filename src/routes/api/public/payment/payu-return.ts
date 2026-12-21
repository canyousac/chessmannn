// Phase 9.3 — PayU return (surl/furl) endpoint.
//
// POST: PayU's response is verified server-side (key, reverse hash, txnid,
// ownership, amount, Verify Payment API) before any state change, then the payer
// is redirected to their status page, which reads the authoritative DB state.
// GET: safe navigation fallback only — never changes state.

import { createFileRoute } from "@tanstack/react-router";

import { registrationStatusPath } from "@/lib/registration/public-link";

const TOKEN_RE = /^[a-f0-9]{16,64}$/i;

function tokenFrom(request: Request): string | null {
  const token = new URL(request.url).searchParams.get("t") ?? "";
  return TOKEN_RE.test(token) ? token : null;
}

function redirectTo(token: string | null): Response {
  const target = token && TOKEN_RE.test(token) ? registrationStatusPath(token) : "/";
  return new Response(null, { status: 303, headers: { Location: target } });
}

async function handlePost(request: Request): Promise<Response> {
  const returnToken = tokenFrom(request);
  let body: Record<string, unknown> = {};
  try {
    const form = await request.formData();
    body = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  } catch {
    return redirectTo(returnToken);
  }
  try {
    const [{ getSupabaseAdmin }, mod] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("@/services/payment/payuReturn.server"),
    ]);
    const outcome = await mod.processPayuReturn(
      body,
      returnToken,
      mod.createPayuReturnDeps(getSupabaseAdmin()),
    );
    return redirectTo(outcome.publicToken ?? returnToken);
  } catch {
    console.error("[payu.return] processing failed");
    return redirectTo(returnToken);
  }
}

export const Route = createFileRoute("/api/public/payment/payu-return")({
  server: {
    handlers: {
      POST: async ({ request }) => handlePost(request),
      GET: async ({ request }) => redirectTo(tokenFrom(request)),
    },
  },
});
