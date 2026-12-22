import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { anonClient } from "@/services/events/loadPublicEvent.server";

export type HomepageTournamentStatus = "all" | "live" | "upcoming";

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
    limit: z.number().int().min(1).max(40).optional().default(12),
    offset: z.number().int().min(0).max(100_000).optional().default(0),
  })
  .refine((filters) => !filters.dateFrom || !filters.dateTo || filters.dateTo >= filters.dateFrom, {
    message: "The end date must be on or after the start date.",
    path: ["dateTo"],
  });

export const getPublicHomepageTournaments = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => homepageInputSchema.parse(data))
  .handler(async ({ data }): Promise<HomepageTournamentPage> => {
    const params = {
      _search: data.search || null,
      _location: data.location || null,
      _status: data.status,
      _format: data.format || null,
      _date_from: data.dateFrom,
      _date_to: data.dateTo,
      _limit: data.limit,
      _offset: data.offset,
    };
    const client = anonClient();
    let { data: rows, error } = await client.rpc("public_homepage_discovery", params);
    if (error && ["PGRST202", "42883"].includes(error.code ?? "")) {
      ({ data: rows, error } = await client.rpc("public_tournament_homepage", params));
    }
    if (error) throw new Error("Tournament discovery is temporarily unavailable.");
    const result = (rows ?? []) as (HomepageTournament & { total_count: number | string })[];
    const items = result.map(({ total_count: _count, ...item }) => item);
    const verification = await loadListingVerification(client, items).catch(
      () => new Map<string, boolean>(),
    );
    return {
      items: items.map((item) => ({
        ...item,
        academy_verified: verification.get(item.submission_id) === true,
      })),
      total: Number(result[0]?.total_count ?? 0),
    };
  });
