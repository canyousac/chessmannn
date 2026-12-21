// Scheduled PayU status sweep. Call from a scheduler (Vercel Cron sends
// `Authorization: Bearer ${CRON_SECRET}`). Returns counts only, never payment
// or customer data.

import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";

function authorized(request: Request): boolean {
  const secret = process.env["CRON_SECRET"];
  if (!secret || secret.length < 16) return false;
  const a = Buffer.from(request.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(request: Request): Promise<Response> {
  if (!authorized(request)) return new Response("Unauthorized", { status: 401 });
  const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { sweepPayuPayments, createPayuSweepDeps } =
    await import("@/services/payment/payuSweep.server");
  const summary = await sweepPayuPayments(createPayuSweepDeps(getSupabaseAdmin()));
  console.info("[payu.sweep] done", JSON.stringify(summary));
  return Response.json(summary);
}

export const Route = createFileRoute("/api/public/payu-reconcile")({
  server: { handlers: { GET: ({ request }) => run(request), POST: ({ request }) => run(request) } },
});
