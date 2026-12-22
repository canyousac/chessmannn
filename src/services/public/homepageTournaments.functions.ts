import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { anonClient } from "@/services/events/loadPublicEvent.server";
import { listingKind } from "@/lib/public/discovery-state";
import { resolvePublicListingRegistration } from "@/services/registration/publicListingRegistration.server";
import { requestAuthToken, viewerClient } from "./viewerClient.server";

export type HomepageTournamentStatus = "all" | "live" | "upcoming";
export type HomepageTournamentSort = "default" | "hyped";

export interface HomepageTournament {
  submission_id: string;
  target_type?: "tournament" | "event";
  tournament_id: string | null;
  event_id?: string | null;
  name: string;
  slug: string;
  pairing_system: string | null;
  num_rounds: number | null;
  /** The discovery RPC returns the target's lifecycle as `target_status`; older rows used `tournament_status`. */
  target_status?: string;
  tournament_status?: string;
  section_count?: number;
  sections?: { name: string; category: string | null }[];
  banner_url?: string | null;
  start_date: string | null;
  end_date: string | null;
  venue: string | null;
  city: string | null;
  academy_name: string;
  academy_logo: string | null;
  /** True when the organizer's saved branding document marks the organiser as verified. */
  academy_verified?: boolean;
  registration_available: boolean;
  /** Null when the hype migration has not been applied yet. */
  hype_count?: number | null;
  viewer_hyped?: boolean;
}

export interface HomepageTournamentPage {
  items: HomepageTournament[];
  total: number;
}

type AnonymousClient = ReturnType<typeof anonClient>;

interface BrandingRow {
  tournament_id?: string | null;
  event_id?: string | null;
  registration_branding?: unknown;
  updated_at?: string | null;
}

function hasVerifiedHost(branding: unknown) {
  if (!branding || typeof branding !== "object") return false;
  const host = (branding as { host?: unknown }).host;
  if (!host || typeof host !== "object") return false;
  return (host as { verified?: unknown }).verified === true;
}

/**
 * The registration form's branding document is the source of truth for the
 * verified organiser seal, so discovery reads the same flag as registration.
 * A lookup failure only hides the seal; it never hides a published listing.
 */
async function loadListingVerification(client: AnonymousClient, items: HomepageTournament[]) {
  const tournamentIds = Array.from(
    new Set(
      items
        .map((item) => (item.target_type === "event" ? null : item.tournament_id))
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const eventIds = Array.from(
    new Set(
      items
        .map((item) => (item.target_type === "event" ? item.event_id : null))
        .filter((id): id is string => Boolean(id)),
    ),
  );
  if (tournamentIds.length === 0 && eventIds.length === 0) return new Map<string, boolean>();

  const tournamentForms = tournamentIds.length
    ? await client
        .from("registration_forms")
        .select("tournament_id, registration_branding, updated_at")
        .eq("status", "published")
        .in("tournament_id", tournamentIds)
    : { data: [] as BrandingRow[], error: null };
  const eventForms = eventIds.length
    ? await client
        .from("registration_forms")
        .select("event_id, registration_branding, updated_at")
        .eq("status", "published")
        .in("event_id", eventIds)
    : { data: [] as BrandingRow[], error: null };
  const eventFallbacks = eventIds.length
    ? await client.from("events").select("id, registration_branding").in("id", eventIds)
    : { data: [] as { id: string; registration_branding?: unknown }[], error: null };

  const formByTournament = new Map<string, { branding: unknown; updatedAt: string }>();
  for (const row of (tournamentForms.data ?? []) as BrandingRow[]) {
    if (!row.tournament_id) continue;
    const current = formByTournament.get(row.tournament_id);
    const updatedAt = row.updated_at ?? "";
    if (!current || updatedAt > current.updatedAt) {
      formByTournament.set(row.tournament_id, { branding: row.registration_branding, updatedAt });
    }
  }
  const formByEvent = new Map<string, { branding: unknown; updatedAt: string }>();
  for (const row of (eventForms.data ?? []) as BrandingRow[]) {
    if (!row.event_id) continue;
    const current = formByEvent.get(row.event_id);
    const updatedAt = row.updated_at ?? "";
    if (!current || updatedAt > current.updatedAt) {
      formByEvent.set(row.event_id, { branding: row.registration_branding, updatedAt });
    }
  }
  const eventBranding = new Map<string, unknown>();
  for (const row of (eventFallbacks.data ?? []) as {
    id: string;
    registration_branding?: unknown;
  }[]) {
    eventBranding.set(row.id, row.registration_branding);
  }

  const verifiedBySubmission = new Map<string, boolean>();
  for (const item of items) {
    if (item.target_type === "event") {
      const eventId = item.event_id ?? null;
      if (!eventId) continue;
      const form = formByEvent.get(eventId);
      const verified = form
        ? hasVerifiedHost(form.branding)
        : hasVerifiedHost(eventBranding.get(eventId));
      verifiedBySubmission.set(item.submission_id, verified);
    } else if (item.tournament_id) {
      const form = formByTournament.get(item.tournament_id);
      verifiedBySubmission.set(item.submission_id, form ? hasVerifiedHost(form.branding) : false);
    }
  }
  return verifiedBySubmission;
}

const homepageInputSchema = z
  .object({
    search: z.string().trim().max(120).optional().default(""),
    location: z.string().trim().max(120).optional().default(""),
    status: z.enum(["all", "live", "upcoming"]).optional().default("all"),
    format: z.string().trim().max(40).optional().default(""),
    dateFrom: z.iso.date().nullable().optional().default(null),
    dateTo: z.iso.date().nullable().optional().default(null),
    sort: z.enum(["default", "hyped"]).optional().default("default"),
    limit: z.number().int().min(1).max(40).optional().default(12),
    offset: z.number().int().min(0).max(100_000).optional().default(0),
  })
  .refine((filters) => !filters.dateFrom || !filters.dateTo || filters.dateTo >= filters.dateFrom, {
    message: "The end date must be on or after the start date.",
    path: ["dateTo"],
  });

const MISSING_RPC_CODES = new Set(["PGRST202", "42883"]);

function normalizeHypeCount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function listingIdentity(item: HomepageTournament) {
  if (item.target_type === "event") {
    return item.event_id ? (`event:${item.event_id}` as const) : null;
  }
  return item.tournament_id ? (`tournament:${item.tournament_id}` as const) : null;
}

/**
 * Fallback used only before the hype migration is applied to the discovery
 * RPC: reads aggregate counts for the visible page in two batch RPCs (never
 * one query per card). Returns null when the hype RPCs are unavailable too.
 */
async function loadHypeStatesForItems(client: AnonymousClient, items: HomepageTournament[]) {
  const tournamentIds = Array.from(
    new Set(
      items
        .filter((item) => item.target_type !== "event")
        .map((item) => item.tournament_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const eventIds = Array.from(
    new Set(
      items
        .filter((item) => item.target_type === "event")
        .map((item) => item.event_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const empty = { data: [] as Array<Record<string, unknown>>, error: null };
  const [tournamentResult, eventResult] = await Promise.all([
    tournamentIds.length
      ? client.rpc("listing_hype_states", {
          _listing_type: "tournament",
          _listing_ids: tournamentIds,
        })
      : Promise.resolve(empty),
    eventIds.length
      ? client.rpc("listing_hype_states", {
          _listing_type: "event",
          _listing_ids: eventIds,
        })
      : Promise.resolve(empty),
  ]);
  if (tournamentResult.error || eventResult.error) return null;

  const states = new Map<string, { hype_count: number; viewer_hyped: boolean }>();
  for (const [type, rows] of [
    ["tournament", tournamentResult.data],
    ["event", eventResult.data],
  ] as const) {
    for (const row of (rows ?? []) as Array<Record<string, unknown>>) {
      states.set(`${type}:${String(row.listing_id)}`, {
        hype_count: Number(row.hype_count ?? 0),
        viewer_hyped: row.viewer_hyped === true,
      });
    }
  }
  return states;
}

function compareHypeRank(a: HomepageTournament, b: HomepageTournament) {
  const hype = (b.hype_count ?? 0) - (a.hype_count ?? 0);
  if (hype !== 0) return hype;
  const aDate = a.start_date ?? "9999-12-31";
  const bDate = b.start_date ?? "9999-12-31";
  if (aDate !== bDate) return aDate < bDate ? -1 : 1;
  return a.name.localeCompare(b.name);
}

/**
 * The discovery RPC only reports whether a published form exists. Resolve the
 * same authoritative availability decision used by the public registration
 * pages for the listings that could accept entries, bounded so one page cannot
 * fan out unbounded database work.
 */
async function resolveDiscoveryRegistration(items: HomepageTournament[]) {
  const available = new Map<string, boolean>();
  const candidates = items.filter((item) => item.registration_available);
  let next = 0;
  async function worker() {
    while (next < candidates.length) {
      const item = candidates[next++]!;
      const state = await resolvePublicListingRegistration(listingKind(item), item.slug);
      available.set(item.submission_id, state.available);
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, candidates.length) }, worker));
  return available;
}

export const getPublicHomepageTournaments = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => homepageInputSchema.parse(data))
  .handler(async ({ data }): Promise<HomepageTournamentPage> => {
    const legacyParams = {
      _search: data.search || null,
      _location: data.location || null,
      _status: data.status,
      _format: data.format || null,
      _date_from: data.dateFrom,
      _date_to: data.dateTo,
      _limit: data.limit,
      _offset: data.offset,
    };
    const client = viewerClient();
    let legacyRpc = false;
    let { data: rows, error } = await client.rpc("public_homepage_discovery", {
      ...legacyParams,
      _sort: data.sort,
    });
    if (error && MISSING_RPC_CODES.has(error.code ?? "")) {
      // Discover RPC predates the hype migration: keep discovery working.
      legacyRpc = true;
      ({ data: rows, error } = await client.rpc("public_homepage_discovery", legacyParams));
      if (error && MISSING_RPC_CODES.has(error.code ?? "")) {
        ({ data: rows, error } = await client.rpc("public_tournament_homepage", legacyParams));
      }
    }
    if (error) throw new Error("Tournament discovery is temporarily unavailable.");
    const result = (rows ?? []) as (HomepageTournament & { total_count: number | string })[];
    let items: HomepageTournament[] = result.map(({ total_count: _count, ...item }) => ({
      ...item,
      hype_count: normalizeHypeCount(item.hype_count),
      viewer_hyped: item.viewer_hyped === true,
    }));

    if (legacyRpc && items.length > 0) {
      const states = await loadHypeStatesForItems(client, items).catch(() => null);
      if (states) {
        items = items.map((item) => {
          const identity = listingIdentity(item);
          const state = identity ? states.get(identity) : undefined;
          return {
            ...item,
            hype_count: state?.hype_count ?? 0,
            viewer_hyped: state?.viewer_hyped ?? false,
          };
        });
        if (data.sort === "hyped") items = [...items].sort(compareHypeRank);
      }
    }

    const verification = await loadListingVerification(anonClient(), items).catch(
      () => new Map<string, boolean>(),
    );
    const registration = await resolveDiscoveryRegistration(items).catch(
      () => new Map<string, boolean>(),
    );

    let guestHyped: Set<string> = new Set();
    if (!requestAuthToken()) {
      const { existingGuestVisitorKey, loadGuestHypeViewerFlags } =
        await import("./guestHype.server");
      const visitorKey = existingGuestVisitorKey();
      if (visitorKey) {
        const eventIds = Array.from(
          new Set(
            items
              .map((item) => (item.target_type === "event" ? item.event_id : null))
              .filter((id): id is string => Boolean(id)),
          ),
        );
        const tournamentIds = Array.from(
          new Set(
            items
              .map((item) => (item.target_type === "event" ? null : item.tournament_id))
              .filter((id): id is string => Boolean(id)),
          ),
        );
        guestHyped = await loadGuestHypeViewerFlags({
          visitorKey,
          eventIds,
          tournamentIds,
        }).catch(() => new Set<string>());
      }
    }

    return {
      items: items.map((item) => {
        const identity = listingIdentity(item);
        return {
          ...item,
          academy_verified: verification.get(item.submission_id) === true,
          registration_available:
            item.registration_available && registration.get(item.submission_id) === true,
          viewer_hyped:
            item.viewer_hyped === true || (identity !== null && guestHyped.has(identity)),
        };
      }),
      total: Number(result[0]?.total_count ?? 0),
    };
  });
