import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  setCookie: vi.fn(),
  getRequestIP: vi.fn(() => "203.0.113.7"),
  rpc: vi.fn(),
  adminReady: true,
}));

vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => state.cookie,
  setCookie: (...args: unknown[]) => {
    state.setCookie(...args);
    state.cookie = String(args[1]);
  },
  getRequestIP: () => state.getRequestIP(),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  getSupabaseAdmin: () => {
    if (!state.adminReady) throw new Error("missing service role key");
    return { rpc: (...args: unknown[]) => state.rpc(...args) };
  },
}));

import {
  existingGuestVisitorKey,
  GUEST_VISITOR_COOKIE,
  loadGuestHypeViewerFlags,
  recordGuestListingHype,
  requestIpKey,
  resolveGuestVisitorKey,
} from "@/services/public/guestHype.server";

const listingId = "11111111-1111-4111-8111-111111111111";
const visitorKey = "a".repeat(64);
const ipKey = "b".repeat(64);

beforeEach(() => {
  state.cookie = undefined;
  state.setCookie.mockReset();
  state.getRequestIP.mockReset();
  state.getRequestIP.mockReturnValue("203.0.113.7");
  state.rpc.mockReset();
  state.adminReady = true;
});

describe("anonymous hype visitor identity", () => {
  it("creates an HttpOnly cookie-backed visitor key and reuses it afterwards", () => {
    const first = resolveGuestVisitorKey();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(state.setCookie).toHaveBeenCalledTimes(1);
    const [name, token, options] = state.setCookie.mock.calls[0]!;
    expect(name).toBe(GUEST_VISITOR_COOKIE);
    expect(String(token)).toMatch(/^[A-Za-z0-9_-]{32,128}$/);
    expect(options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    expect((options as { maxAge: number }).maxAge).toBeGreaterThan(0);

    const second = resolveGuestVisitorKey();
    expect(second).toBe(first);
    expect(state.setCookie).toHaveBeenCalledTimes(1);
  });

  it("never returns or stores the raw cookie token as the database visitor key", () => {
    const key = resolveGuestVisitorKey();
    expect(state.cookie).toBeTruthy();
    expect(key).not.toBe(state.cookie);
    expect(key).toHaveLength(64);
  });

  it("reads an existing visitor without creating a cookie, and rejects malformed values", () => {
    expect(existingGuestVisitorKey()).toBeNull();
    state.cookie = "too-short";
    expect(existingGuestVisitorKey()).toBeNull();
    state.cookie = "valid-visitor-token-with-enough-entropy-1234";
    expect(existingGuestVisitorKey()).toMatch(/^[0-9a-f]{64}$/);
    expect(state.setCookie).not.toHaveBeenCalled();
  });

  it("hashes the request IP for throttling and tolerates a missing IP", () => {
    const first = requestIpKey();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toContain("203.0.113.7");
    expect(requestIpKey()).toBe(first);

    state.getRequestIP.mockReturnValue("198.51.100.9");
    expect(requestIpKey()).not.toBe(first);

    state.getRequestIP.mockReturnValue(undefined);
    expect(requestIpKey()).toBeNull();
  });
});

describe("anonymous hype writes", () => {
  it("calls the service-role guest RPC with the hashed visitor key and returns its state", async () => {
    state.rpc.mockResolvedValue({
      data: [{ hype_count: "7", viewer_hyped: true, already_hyped: true }],
      error: null,
    });

    const result = await recordGuestListingHype({
      listingType: "event",
      listingId,
      visitorKey,
      ipKey,
    });

    expect(state.rpc).toHaveBeenCalledWith("add_listing_guest_hype", {
      _listing_type: "event",
      _listing_id: listingId,
      _visitor_key: visitorKey,
      _ip_key: ipKey,
    });
    expect(result).toEqual({ hype_count: 7, viewer_hyped: true, already_hyped: true });
  });

  it("reports a friendly message for the database visitor or IP limit", async () => {
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "rate_limited" },
    });

    await expect(
      recordGuestListingHype({ listingType: "tournament", listingId, visitorKey, ipKey }),
    ).rejects.toThrow("You've reached the hype limit for now. Please try again later.");
  });

  it("reports ineligible listings and missing guest RPCs without leaking details", async () => {
    state.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "listing_not_eligible" },
    });
    await expect(
      recordGuestListingHype({ listingType: "event", listingId, visitorKey, ipKey }),
    ).rejects.toThrow("This listing isn't open to hype right now.");

    state.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "42883", message: "function add_listing_guest_hype does not exist" },
    });
    await expect(
      recordGuestListingHype({ listingType: "event", listingId, visitorKey, ipKey }),
    ).rejects.toThrow("Hype isn't available right now. Please try again later.");
  });

  it("fails safely when the server has no service-role credentials", async () => {
    state.adminReady = false;
    await expect(
      recordGuestListingHype({ listingType: "event", listingId, visitorKey, ipKey }),
    ).rejects.toThrow("Hype isn't available right now. Please try again later.");
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("anonymous hype viewer state", () => {
  it("maps the visitor's hyped listings for the requested ids", async () => {
    state.rpc.mockResolvedValue({
      data: [{ listing_type: "event", listing_id: listingId }],
      error: null,
    });
    const flags = await loadGuestHypeViewerFlags({
      visitorKey,
      eventIds: [listingId],
      tournamentIds: [],
    });
    expect(state.rpc).toHaveBeenCalledWith("listing_guest_hype_viewer", {
      _visitor_key: visitorKey,
      _event_ids: [listingId],
      _tournament_ids: [],
    });
    expect(flags.has(`event:${listingId}`)).toBe(true);
    expect(flags.size).toBe(1);
  });

  it("returns an empty set when there is nothing to look up or the RPC fails", async () => {
    const empty = await loadGuestHypeViewerFlags({
      visitorKey,
      eventIds: [],
      tournamentIds: [],
    });
    expect(empty.size).toBe(0);
    expect(state.rpc).not.toHaveBeenCalled();

    state.rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "missing" } });
    const failed = await loadGuestHypeViewerFlags({
      visitorKey,
      eventIds: [],
      tournamentIds: [listingId],
    });
    expect(failed.size).toBe(0);
  });
});
