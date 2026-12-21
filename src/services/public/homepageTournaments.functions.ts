import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { anonClient } from "@/services/events/loadPublicEvent.server";

export type HomepageTournamentStatus = "all" | "live" | "upcoming";

export interface HomepageTournament {
  submission_id: string;
  tournament_id: string;
  name: string;
  slug: string;
  pairing_system: string;
  num_rounds: number;
  tournament_status: string;
  start_date: string | null;
  end_date: string | null;
  venue: string | null;
  city: string | null;
  academy_name: string;
  academy_logo: string | null;
  registration_available: boolean;
}

export interface HomepageTournamentPage {
  items: HomepageTournament[];
  total: number;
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
    const { data: rows, error } = await anonClient().rpc("public_tournament_homepage", {
      _search: data.search || null,
      _location: data.location || null,
      _status: data.status,
      _format: data.format || null,
      _date_from: data.dateFrom,
      _date_to: data.dateTo,
      _limit: data.limit,
      _offset: data.offset,
    });
    if (error) throw new Error("Tournament discovery is temporarily unavailable.");
    const result = (rows ?? []) as (HomepageTournament & { total_count: number | string })[];
    return {
      items: result.map(({ total_count: _count, ...item }) => item),
      total: Number(result[0]?.total_count ?? 0),
    };
  });
