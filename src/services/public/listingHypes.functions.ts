// Join the Hype — public listing engagement.
//
// Counts are read through the `listing_hype_states` SECURITY DEFINER RPC so
// visitors never read another visitor's hype rows. Signed-in writes keep using
// the authenticated RPCs. Anonymous visitors use `addGuestListingHype`, which
// identifies the visitor through a server-set HttpOnly cookie, hashes the
// cookie token, and calls a service-role-only RPC with its own duplicate and
// rate-limit checks. The service-role key never leaves the server.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SlidingWindowRateLimiter } from "@/lib/registration/rate-limit";
import { viewerClient, requestAuthToken } from "./viewerClient.server";

export type ListingType = "event" | "tournament";

export interface ListingHypeState {
  listing_id: string;
  hype_count: number;
  viewer_hyped: boolean;
  eligible: boolean;
}

export interface ListingHypeStatesResult {
  /** False when the hype migration has not been applied yet. */
  available: boolean;
  states: ListingHypeState[];
}

export interface HypeToggleResult {
  hype_count: number;
  viewer_hyped: boolean;
}

export interface GuestHypeResult {
  hype_count: number;
  viewer_hyped: boolean;
  /** True when this visitor already hyped the listing earlier. */
  already_hyped: boolean;
}

const listingTypeSchema = z.enum(["event", "tournament"]);
const listingIdSchema = z.string().uuid();

const statesInputSchema = z.object({
  listing_type: listingTypeSchema,
  listing_ids: z.array(listingIdSchema).min(1).max(60),
});

const toggleInputSchema = z.object({
  listing_type: listingTypeSchema,
  listing_id: listingIdSchema,
});

const MISSING_RPC_CODES = new Set(["PGRST202", "42883"]);

function isMissingRpc(error: { code?: string | null } | null | undefined): boolean {
  return MISSING_RPC_CODES.has(error?.code ?? "");
}

/** Per-worker first line of defence; the SQL RPC enforces its own burst cap. */
const hypeWriteLimiter = new SlidingWindowRateLimiter({ limit: 20, windowMs: 60_000 });
const guestVisitorLimiter = new SlidingWindowRateLimiter({ limit: 30, windowMs: 60_000 });
const guestIpLimiter = new SlidingWindowRateLimiter({ limit: 60, windowMs: 60_000 });

function toggleFailure(error: { code?: string | null; message?: string | null }): Error {
  if (isMissingRpc(error))
    return new Error("Hype isn't available right now. Please try again later.");
  const message = error.message ?? "";
  if (message.includes("listing_not_eligible"))
    return new Error("This listing isn't open to hype right now.");
  if (message.includes("rate_limited"))
    return new Error("You're hyping a bit too fast. Try again in a minute.");
  if (error.code === "42501" || message.includes("not_authenticated"))
    return new Error("Sign in to join the hype.");
  return new Error("Could not save your hype. Please try again.");
}

function normalizeToggleRow(rows: unknown, viewerHyped: boolean): HypeToggleResult {
  const row = (Array.isArray(rows) ? rows[0] : rows) as
    { hype_count?: number | string | null; viewer_hyped?: boolean | null } | null | undefined;
  return {
    hype_count: Number(row?.hype_count ?? 0),
    viewer_hyped: row?.viewer_hyped === true || viewerHyped,
  };
}

async function guestViewerFlags(input: {
  listingType: ListingType;
  listingIds: string[];
}): Promise<Set<string>> {
  if (requestAuthToken()) return new Set();
  const { existingGuestVisitorKey, loadGuestHypeViewerFlags } = await import("./guestHype.server");
  const visitorKey = existingGuestVisitorKey();
  if (!visitorKey) return new Set();
  return loadGuestHypeViewerFlags({
    visitorKey,
    eventIds: input.listingType === "event" ? input.listingIds : [],
    tournamentIds: input.listingType === "tournament" ? input.listingIds : [],
  });
}

/** Batch aggregate counts + the caller's own hype state for visible listings. */
export const getListingHypeStates = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => statesInputSchema.parse(data))
  .handler(async ({ data }): Promise<ListingHypeStatesResult> => {
    const { data: rows, error } = await viewerClient().rpc("listing_hype_states", {
      _listing_type: data.listing_type,
      _listing_ids: data.listing_ids,
    });
    if (error) {
      if (isMissingRpc(error)) return { available: false, states: [] };
      throw new Error("Could not load hype counts. Please try again.");
    }
    const guestFlags = await guestViewerFlags({
      listingType: data.listing_type,
      listingIds: data.listing_ids,
    }).catch(() => new Set<string>());
    const states = ((rows ?? []) as Array<Record<string, unknown>>).map((row) => {
      const listingId = String(row.listing_id);
      return {
        listing_id: listingId,
        hype_count: Number(row.hype_count ?? 0),
        viewer_hyped:
          row.viewer_hyped === true || guestFlags.has(`${data.listing_type}:${listingId}`),
        eligible: row.eligible === true,
      };
    });
    return { available: true, states };
  });

/** Adds the signed-in user's hype. Idempotent; one active hype per listing. */
export const addListingHype = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => toggleInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<HypeToggleResult> => {
    if (!hypeWriteLimiter.check(context.userId).allowed) {
      throw new Error("You're hyping a bit too fast. Try again in a minute.");
    }
    const { data: rows, error } = await context.supabase.rpc("add_listing_hype", {
      _listing_type: data.listing_type,
      _listing_id: data.listing_id,
    });
    if (error) throw toggleFailure(error);
    return normalizeToggleRow(rows, true);
  });

/** Removes the signed-in user's own hype and returns the new total. */
export const removeListingHype = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => toggleInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<HypeToggleResult> => {
    if (!hypeWriteLimiter.check(context.userId).allowed) {
      throw new Error("You're hyping a bit too fast. Try again in a minute.");
    }
    const { data: rows, error } = await context.supabase.rpc("remove_listing_hype", {
      _listing_type: data.listing_type,
      _listing_id: data.listing_id,
    });
    if (error) throw toggleFailure(error);
    return normalizeToggleRow(rows, false);
  });

/**
 * Adds one hype for an anonymous visitor. The visitor is identified by a
 * server-issued HttpOnly cookie, so the record persists across reloads without
 * an account. Duplicate hypes are idempotent and reported as `already_hyped`.
 */
export const addGuestListingHype = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => toggleInputSchema.parse(data))
  .handler(async ({ data }): Promise<GuestHypeResult> => {
    const { resolveGuestVisitorKey, requestIpKey, recordGuestListingHype } =
      await import("./guestHype.server");
    const visitorKey = resolveGuestVisitorKey();
    const ipKey = requestIpKey();
    const visitorAllowed = guestVisitorLimiter.check(visitorKey).allowed;
    const ipAllowed = ipKey === null || guestIpLimiter.check(ipKey).allowed;
    if (!visitorAllowed || !ipAllowed) {
      throw new Error("You're hyping a bit too fast. Try again in a minute.");
    }
    return recordGuestListingHype({
      listingType: data.listing_type,
      listingId: data.listing_id,
      visitorKey,
      ipKey,
    });
  });
