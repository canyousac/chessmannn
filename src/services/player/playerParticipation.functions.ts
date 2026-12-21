import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import type { ParticipationEntry } from "@/lib/registration/participation";
import { fetchPlayerParticipation } from "./playerParticipation.server";

const schema = z.object({ playerIds: z.array(z.guid()).max(1000) });

/** Read-only registration history for a set of players in the current org. */
export const listPlayerParticipation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => schema.parse(data))
  .handler(async ({ data, context }): Promise<ParticipationEntry[]> => {
    const org = await getCurrentOrganization(context);
    return fetchPlayerParticipation(context.supabase, org.id, data.playerIds);
  });
