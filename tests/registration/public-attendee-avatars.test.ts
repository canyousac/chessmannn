import { beforeEach, describe, expect, it, vi } from "vitest";
import { avatarBySlug } from "@/lib/avatars/player-avatar";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    inputValidator: () => ({
      handler: (handler: (input: unknown) => unknown) => handler,
    }),
  }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  getSupabaseAdmin: () => ({ from: query }),
}));

import { getPublicAttendees } from "@/services/registration/publicAttendees.functions";

function response(data: unknown) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    neq: () => chain,
    is: () => chain,
    in: () => chain,
    maybeSingle: () => Promise.resolve({ data, error: null }),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data, error: null }).then(resolve),
  };
  return chain;
}

function registration(id: string, playerId: string | null, parentId: string | null = null) {
  return {
    id,
    form_id: "form",
    parent_registration_id: parentId,
    full_name: "Registered Player",
    player_id: playerId,
  };
}

describe("public attendee avatars", () => {
  beforeEach(() => query.mockReset());

  it("gives pending entries pictures without replacing saved assignments", async () => {
    query.mockImplementation((table: string) =>
      response(
        table === "registration_forms"
          ? { id: "form" }
          : table === "players"
            ? [{ id: "player", avatar_slug: "horse" }]
            : [
                registration("pending-a", null),
                registration("approved", "player"),
                registration("pending-b", null),
              ],
      ),
    );
    const result = await getPublicAttendees({ data: { token: "public-form-token" } });
    const urls = result.people.map((person) => person.avatarUrl);
    expect(result.total).toBe(3);
    expect(urls.every((url) => url?.startsWith("/avatars/"))).toBe(true);
    expect(new Set(urls).size).toBe(3);
    expect(urls[1]).toBe(avatarBySlug("horse")?.url);
    expect((await getPublicAttendees({ data: { token: "public-form-token" } })).people).toEqual(
      result.people,
    );
  });

  it("inherits a linked parent's saved avatar and excludes the parent from the count", async () => {
    query.mockImplementation((table: string) =>
      response(
        table === "registration_forms"
          ? { id: "form" }
          : table === "players"
            ? [{ id: "player", avatar_slug: "alpaca" }]
            : [registration("parent", "player"), registration("entry", null, "parent")],
      ),
    );
    const result = await getPublicAttendees({ data: { token: "public-form-token" } });
    expect(result.total).toBe(1);
    expect(result.people[0]?.avatarUrl).toBe(avatarBySlug("alpaca")?.url);
  });

  it("keeps identical saved avatars unchanged rather than drawing replacements", async () => {
    query.mockImplementation((table: string) =>
      response(
        table === "registration_forms"
          ? { id: "form" }
          : table === "players"
            ? [{ id: "player", avatar_slug: "horse" }]
            : [registration("entry-a", "player"), registration("entry-b", "player")],
      ),
    );
    const result = await getPublicAttendees({ data: { token: "public-form-token" } });
    expect(result.people.map((person) => person.avatarUrl)).toEqual([
      avatarBySlug("horse")?.url,
      avatarBySlug("horse")?.url,
    ]);
  });
});
