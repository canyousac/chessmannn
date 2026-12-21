// Online Tournaments, Phase 8 — protected scheduler entry point for result sync (not scheduled on Vercel Hobby).
//
// Called by Vercel Cron (vercel.json), which sends
// `Authorization: Bearer ${CRON_SECRET}`. Anything else is rejected before any
// database or Lichess access. The response carries counts only — no names,
// no ids beyond the integration id, no credentials.

import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";

const TOTAL_BUDGET_MS = 50_000;

function authorized(request: Request): boolean {
  const secret = process.env["CRON_SECRET"];
  if (!secret || secret.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(request: Request): Promise<Response> {
  if (!authorized(request)) return new Response("Unauthorized", { status: 401 });

  const { dueIntegrations, syncAdminClient, syncIntegration } =
    await import("@/services/online/resultSync.server");
  const db = syncAdminClient();
  const started = Date.now();
  const due = await dueIntegrations(db);
  const reports = [];
  for (const integration of due) {
    const left = TOTAL_BUDGET_MS - (Date.now() - started);
    if (left < 5_000) break;
    const r = await syncIntegration(integration, { db, budgetMs: Math.min(left, 45_000) });
    reports.push({
      integrationId: r.integrationId,
      skipped: r.skipped ?? null,
      gamesWritten: r.gamesWritten,
      standings: r.standings,
      resultsFinal: r.resultsFinal,
      error: r.error ?? null,
    });
    if (r.error === "rate_limited") break;
  }
  return Response.json(
    { visited: reports.length, due: due.length, reports },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export const Route = createFileRoute("/api/public/online-sync")({
  server: {
    handlers: {
      GET: ({ request }) => run(request),
      POST: ({ request }) => run(request),
    },
  },
});
