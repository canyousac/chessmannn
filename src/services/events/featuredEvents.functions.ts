import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  FALLBACK_SUPABASE_URL,
  FALLBACK_SUPABASE_PUBLISHABLE_KEY,
} from "@/integrations/supabase/config";
import {
  createFeaturedSchema,
  featureExistingSchema,
  featuredSourceSchema,
  featuredRegistrationPath,
  type FeaturedEvent,
  type FeaturedRegistrationForm,
} from "@/lib/events/featured-events";
import { parseBranding, resolveHeroSources } from "@/lib/events/registration-branding";
import { DEFAULT_EVENT_BANNER } from "@/lib/events/default-banner";

function featureError(message: string): Error {
  return new Error(
    /schema cache|does not exist|could not find/i.test(message)
      ? "Featured events needs its database update applied before it can be used."
      : message,
  );
}

export const listFeaturedEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => featuredSourceSchema.parse(data))
  .handler(async ({ data, context }): Promise<FeaturedEvent[]> => {
    const result = await context.supabase.rpc("list_featured_events", {
      _kind: data.kind,
      _id: data.id,
    });
    if (result.error) throw featureError(result.error.message);
    return result.data ?? [];
  });

// Event sections share the parent event's featured list; only events and
// standalone tournaments own one.
async function assertOwnsFeaturedList(
  supabase: { from: (t: "tournaments") => any }, // eslint-disable-line @typescript-eslint/no-explicit-any
  source: { kind: "event" | "tournament"; id: string },
) {
  if (source.kind !== "tournament") return;
  const { data } = await supabase
    .from("tournaments")
    .select("event_id")
    .eq("id", source.id)
    .maybeSingle();
  if (data?.event_id) {
    throw new Error(
      "This tournament is part of an event. Edit the event's featured events instead.",
    );
  }
}

export const createFeaturedEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => createFeaturedSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertOwnsFeaturedList(context.supabase, data.source);
    const result = await context.supabase.rpc("create_featured_event", {
      _source_kind: data.source.kind,
      _source_id: data.source.id,
      _kind: data.kind,
      _name: data.name,
      _date: data.date,
    });
    if (result.error) throw featureError(result.error.message);
    return { id: String(result.data) };
  });

export const featureExistingEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => featureExistingSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertOwnsFeaturedList(context.supabase, data.source);
    const result = await context.supabase.rpc("feature_existing_target", {
      _source_kind: data.source.kind,
      _source_id: data.source.id,
      _target_kind: data.kind,
      _target_id: data.target_id,
    });
    if (result.error) throw featureError(result.error.message);
    return { id: String(result.data) };
  });

export const removeFeaturedEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.guid() }).parse(data))
  .handler(async ({ data, context }) => {
    const result = await context.supabase
      .from("featured_events")
      .delete()
      .eq("id", data.id)
      .select("id")
      .single();
    if (result.error) throw featureError(result.error.message);
    return { id: data.id };
  });

export const getPublicFeaturedEvents = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z
      .object({
        kind: z.enum(["event", "tournament", "event-registration", "registration"]),
        key: z.string().min(1).max(200),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<FeaturedEvent[]> => {
    const url =
      process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? FALLBACK_SUPABASE_URL;
    const key =
      process.env["SUPABASE_PUBLISHABLE_KEY"] ??
      process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
      FALLBACK_SUPABASE_PUBLISHABLE_KEY;
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const headers = new Headers(init?.headers);
          if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`)
            headers.delete("Authorization");
          headers.set("apikey", key);
          return fetch(input, { ...init, headers });
        },
      },
    });
    // Pages of an event's tournaments show the parent event's featured list.
    let source: { kind: typeof data.kind; key: string } = data;
    let tournamentId: string | null = null;
    if (data.kind === "tournament") {
      const t = await client.from("tournaments").select("id").eq("slug", data.key).maybeSingle();
      tournamentId = t.data?.id ?? null;
    } else if (data.kind === "registration" && /^[0-9a-f-]{36}$/i.test(data.key)) {
      const r = await client
        .from("registration_forms")
        .select("tournament_id")
        .eq("public_token", data.key)
        .maybeSingle();
      tournamentId = r.data?.tournament_id ?? null;
    }
    if (tournamentId) {
      const t = await client
        .from("tournaments")
        .select("event_id")
        .eq("id", tournamentId)
        .maybeSingle();
      if (t.data?.event_id) {
        const e = await client
          .from("events")
          .select("slug")
          .eq("id", t.data.event_id)
          .maybeSingle();
        if (e.data?.slug) source = { kind: "event", key: e.data.slug };
      }
    }
    const result = await client.rpc("public_featured_events", {
      _kind: source.kind,
      _key: source.key,
    });
    // Older databases keep existing public pages working until migration rollout.
    if (result.error) return [];
    const items: FeaturedEvent[] = result.data ?? [];
    if (!items.length) return [];
    const eventIds = items.filter((item) => item.kind === "event").map((item) => item.target_id);
    const tournamentIds = items
      .filter((item) => item.kind === "tournament")
      .map((item) => item.target_id);
    // Anonymous, narrowly projected published definitions only; no private tokens.
    const columns = "event_id,tournament_id,public_token,status,registration_branding";
    const [eventForms, tournamentForms, events] = await Promise.all([
      eventIds.length
        ? client
            .from("registration_forms")
            .select(columns)
            .in("event_id", eventIds)
            .eq("status", "published")
            .order("created_at")
        : Promise.resolve({ data: [], error: null }),
      tournamentIds.length
        ? client
            .from("registration_forms")
            .select(columns)
            .in("tournament_id", tournamentIds)
            .eq("status", "published")
            .order("created_at")
        : Promise.resolve({ data: [], error: null }),
      eventIds.length
        ? client.from("events").select("id,registration_branding").in("id", eventIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (eventForms.error || tournamentForms.error || events.error) {
      throw new Error("Featured registrations could not be loaded. Please try again.");
    }
    const forms: FeaturedRegistrationForm[] = [
      ...(eventForms.data ?? []),
      ...(tournamentForms.data ?? []),
    ];
    return items.map((item) => {
      const matching = forms.filter((form) =>
        item.kind === "event"
          ? form.event_id === item.target_id
          : form.tournament_id === item.target_id,
      );
      const form =
        item.kind === "event"
          ? (matching.find((entry) => entry.tournament_id === null) ?? matching[0])
          : matching[0];
      const document = form?.registration_branding;
      const legacy = events.data?.find(
        (event) => event.id === item.target_id,
      )?.registration_branding;
      const branding = parseBranding(
        document && typeof document === "object" && Object.keys(document).length
          ? document
          : legacy,
      );
      return {
        ...item,
        registration_path: featuredRegistrationPath(item, forms),
        banner_url: resolveHeroSources(branding.hero, DEFAULT_EVENT_BANNER).desktop,
      };
    });
  });
