import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import {
  AD_SLOTS,
  APPROVED_AD_HOSTS,
  DESTINATION_MESSAGES,
  destinationProblem,
  normalizeDomain,
  isSafeImageUrl,
  pickAdsForSlots,
  type PromoAd,
} from "@/lib/ads/ads";

const AD_COLUMNS =
  "id,name,advertiser,image_url,headline,cta_label,destination_url,is_active,starts_at,ends_at,slots";

type AnyClient = import("@supabase/supabase-js").SupabaseClient;

/**
 * Live approved destination domains. Falls back to the built-in list only
 * when the domains table/function is not installed yet (never widens access).
 */
async function loadApprovedDomains(client: AnyClient): Promise<string[]> {
  const { data, error } = await client.rpc("promo_ad_approved_domain_list");
  if (error || !Array.isArray(data)) return [...APPROVED_AD_HOSTS];
  return (data as unknown[]).filter((d): d is string => typeof d === "string");
}

/** Public read: eligible ads for the slots in priority order (may be empty). Never throws. */
export const getPublicAd = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ slots: z.array(z.enum(AD_SLOTS)).min(1).max(AD_SLOTS.length) }).parse(data),
  )
  .handler(async ({ data }): Promise<PromoAd[]> => {
    try {
      const { publicAnonClient } = await import("@/services/public/loadPublicTournament.server");
      const client = publicAnonClient() as unknown as AnyClient;
      const hosts = await loadApprovedDomains(client);
      const { data: rows, error } = await client
        .from("promo_ads")
        .select(AD_COLUMNS)
        .eq("is_active", true)
        .overlaps("slots", data.slots)
        .limit(20);
      if (error || !rows) return [];
      return pickAdsForSlots(rows as PromoAd[], data.slots, new Date(), hosts).slice(0, 5);
    } catch {
      return [];
    }
  });

type AuthCtx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

async function assertGlobalAdmin(context: AuthCtx) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || data !== true) throw serverError("Only administrators can manage ads.", 403);
}

export const listAdminAds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PromoAd[]> => {
    await assertGlobalAdmin(context);
    const { data, error } = await context.supabase
      .from("promo_ads")
      .select(AD_COLUMNS)
      .order("created_at", { ascending: false });
    if (error) throw serverError(error.message, 500);
    return (data ?? []) as PromoAd[];
  });

export const adInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(120),
    image_url: z.string().trim().refine(isSafeImageUrl, "Image must be an https URL"),
    headline: z.string().trim().max(90).nullable(),
    cta_label: z.string().trim().min(1).max(30),
    destination_url: z
      .string()
      .trim()
      .superRefine((v, ctx) => {
        // Shape/scheme here; the domain allowlist is checked against the live list in saveAd.
        const problem = destinationProblem(v, []);
        if (problem && problem !== "unapproved")
          ctx.addIssue({ code: "custom", message: DESTINATION_MESSAGES[problem] });
      }),
    is_active: z.boolean(),
    starts_at: z.string().datetime({ offset: true }).nullable(),
    ends_at: z.string().datetime({ offset: true }).nullable(),
    slots: z.array(z.enum(AD_SLOTS)).max(AD_SLOTS.length),
  })
  .refine((v) => !v.starts_at || !v.ends_at || new Date(v.ends_at) > new Date(v.starts_at), {
    message: "End must be after start",
    path: ["ends_at"],
  });

export const saveAd = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => adInputSchema.parse(data))
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    const hosts = await loadApprovedDomains(context.supabase);
    if (destinationProblem(data.destination_url, hosts) === "unapproved") {
      const host = new URL(data.destination_url).hostname;
      throw serverError(
        `The domain ${host} is not approved yet. Approve it under "Approved destinations" first.`,
        400,
      );
    }
    const { id, ...fields } = data;
    // created_by / timestamps are stamped by the promo_ads_stamp trigger.
    const row = {
      ...fields,
      headline: fields.headline || null,
      slots: Array.from(new Set(fields.slots)),
    };
    const query = id
      ? context.supabase.from("promo_ads").update(row).eq("id", id)
      : context.supabase.from("promo_ads").insert(row);
    const { error } = await query;
    if (error) throw serverError(destinationDbMessage(error) ?? error.message, 400);
    return { ok: true as const };
  });

function destinationDbMessage(error: { hint?: string | null }): string | null {
  if (error.hint === "invalid") return DESTINATION_MESSAGES.invalid;
  if (error.hint === "unapproved") return DESTINATION_MESSAGES.unapproved;
  return null;
}

export const listApprovedAdDomains = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<string[]> => {
    await assertGlobalAdmin(context);
    return loadApprovedDomains(context.supabase);
  });

export const approvedDomainInput = z.object({
  domain: z
    .string()
    .trim()
    .max(253)
    .transform((v, ctx) => {
      const d = normalizeDomain(v);
      if (!d) {
        ctx.addIssue({
          code: "custom",
          message: "Enter a domain like example.com (no https:// or path).",
        });
        return z.NEVER;
      }
      return d;
    }),
});

export const addApprovedAdDomain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => approvedDomainInput.parse(data))
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    const { error } = await (context.supabase as AnyClient)
      .from("promo_ad_approved_domains")
      .upsert({ domain: data.domain }, { onConflict: "domain", ignoreDuplicates: true });
    if (error) throw serverError(error.message, 400);
    return { ok: true as const, domain: data.domain };
  });

export const removeApprovedAdDomain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => approvedDomainInput.parse(data))
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    const { error } = await (context.supabase as AnyClient)
      .from("promo_ad_approved_domains")
      .delete()
      .eq("domain", data.domain);
    if (error) throw serverError(error.message, 400);
    return { ok: true as const };
  });

export const deleteAd = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    const { error } = await context.supabase.from("promo_ads").delete().eq("id", data.id);
    if (error) throw serverError(error.message, 400);
    return { ok: true as const };
  });

/** Push a saved card live now (is_active=true) or stop it. Admin only; no new rows. */
export const setAdActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid(), active: z.boolean() }).parse(data),
  )
  .handler(async ({ context, data }) => {
    await assertGlobalAdmin(context);
    const { data: ad, error: readErr } = await context.supabase
      .from("promo_ads")
      .select(AD_COLUMNS)
      .eq("id", data.id)
      .maybeSingle();
    if (readErr) throw serverError(readErr.message, 500);
    if (!ad) throw serverError("Card not found.", 404);
    if (data.active) {
      const { adPushBlocker } = await import("@/lib/ads/ads");
      const hosts = await loadApprovedDomains(context.supabase);
      const blocker = adPushBlocker(ad as PromoAd, new Date(), hosts);
      if (blocker) throw serverError(blocker, 400);
    }
    const { error } = await context.supabase
      .from("promo_ads")
      .update({ is_active: data.active })
      .eq("id", data.id);
    if (error) throw serverError(error.message, 400);
    return { ok: true as const };
  });
