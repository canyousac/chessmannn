/**
 * Sprint 5 — audit read API for the admin view.
 *
 * Thin wrapper: authorization + delegation only. Admin-only, academy-scoped,
 * and never trusts a client-supplied academy id — the academy comes from the
 * caller's own active membership.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { assertAcademyAdmin } from "./academy.functions";
import type { AcademyAuditEvent } from "./audit-events";
import { fetchAuditEvents } from "./audit.server";

const auditQuerySchema = z.object({
  action: z.string().min(1).max(120).nullish(),
  actor_user_id: z.string().uuid().nullish(),
  tournament_id: z.string().uuid().nullish(),
  limit: z.number().int().min(1).max(200).default(100),
});

export const listAcademyAuditEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => auditQuerySchema.parse(data ?? {}))
  .handler(async ({ data, context }): Promise<AcademyAuditEvent[]> => {
    const membership = await assertAcademyAdmin(context);
    return fetchAuditEvents(context.supabase, {
      academyId: membership.academyId,
      action: data.action ?? null,
      actorUserId: data.actor_user_id ?? null,
      tournamentId: data.tournament_id ?? null,
      limit: data.limit,
    });
  });
