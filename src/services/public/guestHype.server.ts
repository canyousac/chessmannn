// Anonymous "Join the Hype" — cookie-backed visitor identity and server-side
// guest hype writes.
//
// The raw visitor token lives only in an HttpOnly cookie; the database stores
// a SHA-256 hash of it. Guest writes and viewer-state reads go through
// service-role-only RPCs, so the browser can neither forge a visitor key nor
// read other visitors' rows. The service-role key stays on the server.

import { createHash, randomBytes } from "node:crypto";
import { getCookie, getRequestIP, setCookie } from "@tanstack/react-start/server";

import { getSupabaseAdmin } from "@/integrations/supabase/client.server";

export const GUEST_VISITOR_COOKIE = "cm_hype_visitor";

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const VISITOR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const MISSING_RPC_CODES = new Set(["PGRST202", "42883"]);

function hashKey(scope: string, value: string): string {
  return createHash("sha256").update(`${scope}:${value}`, "utf8").digest("hex");
}

function createVisitorToken(): string {
  return randomBytes(32).toString("base64url");
}

function writeVisitorCookie(token: string): void {
  setCookie(GUEST_VISITOR_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
}

/** Reuses the existing anonymous visitor cookie, or creates and sets one. */
export function resolveGuestVisitorKey(): string {
  const token = getCookie(GUEST_VISITOR_COOKIE);
  if (token && VISITOR_TOKEN_PATTERN.test(token)) return hashKey("visitor", token);
  const next = createVisitorToken();
  writeVisitorCookie(next);
  return hashKey("visitor", next);
}

/** Reads the existing anonymous visitor cookie without creating one. */
export function existingGuestVisitorKey(): string | null {
  const token = getCookie(GUEST_VISITOR_COOKIE);
  if (!token || !VISITOR_TOKEN_PATTERN.test(token)) return null;
  return hashKey("visitor", token);
}

/** Hashed request IP used only for server-side abuse throttling. */
export function requestIpKey(): string | null {
  let ip: string | undefined;
  try {
    ip = getRequestIP({ xForwardedFor: true });
  } catch {
    ip = undefined;
  }
  const normalized = ip?.trim();
  return normalized ? hashKey("ip", normalized) : null;
}

export interface GuestHypeWriteResult {
  hype_count: number;
  viewer_hyped: boolean;
  already_hyped: boolean;
}

export async function recordGuestListingHype(input: {
  listingType: "event" | "tournament";
  listingId: string;
  visitorKey: string;
  ipKey: string | null;
}): Promise<GuestHypeWriteResult> {
  let admin;
  try {
    admin = getSupabaseAdmin();
  } catch {
    throw new Error("Hype isn't available right now. Please try again later.");
  }

  const { data: rows, error } = await admin.rpc("add_listing_guest_hype", {
    _listing_type: input.listingType,
    _listing_id: input.listingId,
    _visitor_key: input.visitorKey,
    _ip_key: input.ipKey,
  });

  if (error) {
    if (MISSING_RPC_CODES.has(error.code ?? "")) {
      throw new Error("Hype isn't available right now. Please try again later.");
    }
    const message = error.message ?? "";
    if (message.includes("listing_not_eligible")) {
      throw new Error("This listing isn't open to hype right now.");
    }
    if (message.includes("rate_limited")) {
      throw new Error("You've reached the hype limit for now. Please try again later.");
    }
    throw new Error("Could not save your hype. Please try again.");
  }

  const row = (Array.isArray(rows) ? rows[0] : rows) as
    { hype_count?: number | string | null; already_hyped?: boolean | null } | null | undefined;

  return {
    hype_count: Number(row?.hype_count ?? 0),
    viewer_hyped: true,
    already_hyped: row?.already_hyped === true,
  };
}

/** Batch viewer state for the anonymous visitor, via the service-role RPC. */
export async function loadGuestHypeViewerFlags(input: {
  visitorKey: string;
  eventIds: string[];
  tournamentIds: string[];
}): Promise<Set<string>> {
  if (input.eventIds.length === 0 && input.tournamentIds.length === 0) return new Set();

  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc("listing_guest_hype_viewer", {
      _visitor_key: input.visitorKey,
      _event_ids: input.eventIds,
      _tournament_ids: input.tournamentIds,
    });
    if (error) return new Set();
    return new Set(
      ((data ?? []) as Array<{ listing_type?: unknown; listing_id?: unknown }>).map(
        (row) => `${String(row.listing_type)}:${String(row.listing_id)}`,
      ),
    );
  } catch {
    return new Set();
  }
}
