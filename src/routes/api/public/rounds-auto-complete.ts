// Unattended safety net for round auto-completion: completes every round whose
// persisted deadline has passed, even when no organizer has the page open.
// Call it from any scheduler (Vercel Cron, pg_cron + pg_net, an uptime pinger)
// with `Authorization: Bearer ${CRON_SECRET}`. Returns a count only.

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
  const { completeDueRounds } = await import("@/services/round/completion.server");
  const { startDueRounds } = await import("@/services/round/start.server");
  const supabase = getSupabaseAdmin();
  const started = await startDueRounds(supabase);
  const completed = await completeDueRounds(supabase, {});
  return Response.json({ completed, started });
}

export const Route = createFileRoute("/api/public/rounds-auto-complete")({
  server: { handlers: { GET: ({ request }) => run(request), POST: ({ request }) => run(request) } },
});
