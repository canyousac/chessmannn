import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import { isSafeImageUrl } from "@/lib/ads/ads";
import {
  isCampaignDestinationOk,
  pushBlocker,
  type PromoCampaign,
  type PublicCampaign,
} from "@/lib/ads/campaigns";

const COLUMNS =
  "id,name,image_url,headline,body,cta_label,destination_url,starts_at,ends_at,activation,pushed_at,stopped_at,archived_at";

export interface LiveCampaigns {
  campaigns: PublicCampaign[];
  nextBoundary: string | null;
}

/** Public read: deliverable campaigns (display fields only). Never throws. */
export const getLiveCampaigns = createServerFn({ method: "GET" }).handler(
  async (): Promise<LiveCampaigns> => {
    try {
      const { publicAnonClient } = await import("@/services/public/loadPublicTournament.server");
      const sb = publicAnonClient();
      const [live, next] = await Promise.all([
        sb.rpc("live_promo_campaigns" as never),
        sb.rpc("next_promo_campaign_boundary" as never),
      ]);
      const rows = (live.error ? [] : (live.data as PublicCampaign[] | null)) ?? [];
      return {
        campaigns: rows.filter((c) => isCampaignDestinationOk(c.destination_url)),
        nextBoundary: next.error ? null : ((next.data as string | null) ?? null),
      };
    } catch {
      return { campaigns: [], nextBoundary: null };
    }
  },
);

type AuthCtx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

async function assertGlobalAdmin(context: AuthCtx) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || data !== true) throw serverError("Only administrators can manage campaigns.", 403);
}

async function loadCampaign(context: AuthCtx, id: string): Promise<PromoCampaign> {
  const { data, error } = await context.supabase
    .from("promo_campaigns")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw serverError(error.message, 500);
  if (!data) throw serverError("Campaign not found.", 404);
  return data as unknown as PromoCampaign;
}

export const listAdminCampaigns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PromoCampaign[]> => {
    await assertGlobalAdmin(context);
    const { data, error } = await context.supabase
      .from("promo_campaigns")
      .select(COLUMNS)
      .order("created_at", { ascending: false });
    if (error) throw serverError(error.message, 500);
    return (data ?? []) as unknown as PromoCampaign[];
  });

export const campaignInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(120),
    image_url: z.string().trim().refine(isSafeImageUrl, "Image must be an https URL"),
    headline: z.string().trim().min(1).max(90),
    body: z.string().trim().max(280).nullable(),
    cta_label: z.string().trim().min(1).max(30),
    destination_url: z
      .string()
      .trim()
      .refine(isCampaignDestinationOk, "Destination must be a valid https link"),
    starts_at: z.string().datetime({ offset: true }).nullable(),
    ends_at: z.string().datetime({ offset: true }).nullable(),
    /** draft = save only; scheduled = deliver from starts_at. Push/stop are separate actions. */
    mode: z.enum(["draft", "scheduled"]),
  })
  .refine((v) => !v.starts_at || !v.ends_at || new Date(v.ends_at) > new Date(v.starts_at), {
    message: "End must be after start",
    path: ["ends_at"],
  })
  .refine((v) => v.mode !== "scheduled" || v.starts_at, {
    message: "A scheduled campaign needs a start time",
    path: ["starts_at"],
  });

export const saveCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => campaignInputSchema.parse(data))
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    const { id, mode, ...fields } = data;
    const row: Record<string, unknown> = { ...fields, body: fields.body || null };
    if (id) {
      const current = await loadCampaign(context, id);
      // Editing a live pushed campaign keeps it pushed; otherwise mode decides.
      if (current.activation !== "pushed") row.activation = mode;
    } else {
      row.activation = mode;
    }
    const q = id
      ? context.supabase.from("promo_campaigns").update(row).eq("id", id)
      : context.supabase.from("promo_campaigns").insert(row);
    const { error } = await q;
    if (error) throw serverError(error.message, 400);
    return { ok: true as const };
  });

const idInput = (data: unknown) => z.object({ id: z.string().uuid() }).parse(data);

export const pushCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(idInput)
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    const c = await loadCampaign(context, data.id);
    const blocker = pushBlocker(c, new Date());
    if (blocker) throw serverError(blocker, 400);
    const { error } = await context.supabase
      .from("promo_campaigns")
      .update({ activation: "pushed", pushed_at: new Date().toISOString(), stopped_at: null })
      .eq("id", data.id);
    if (error) throw serverError(error.message, 400);
    return { ok: true as const };
  });

export const stopCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(idInput)
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    await loadCampaign(context, data.id);
    const { error } = await context.supabase
      .from("promo_campaigns")
      .update({ activation: "stopped", stopped_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw serverError(error.message, 400);
    return { ok: true as const };
  });

export const archiveCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(idInput)
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    const now = new Date().toISOString();
    const { error } = await context.supabase
      .from("promo_campaigns")
      .update({ archived_at: now, activation: "stopped", stopped_at: now })
      .eq("id", data.id);
    if (error) throw serverError(error.message, 400);
    return { ok: true as const };
  });
