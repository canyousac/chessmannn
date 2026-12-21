import { beforeEach, describe, expect, it, vi } from "vitest";

const { authorizeTournament, authorizeEvent, handler, responses, queries } = vi.hoisted(() => ({
  authorizeTournament: vi.fn(),
  authorizeEvent: vi.fn(),
  handler: {
    run: undefined as
      | undefined
      | ((input: {
          data: { scope: string; id: string; selected: string[] };
          context: unknown;
        }) => Promise<unknown>),
  },
  responses: [] as { data: unknown; error: null }[],
  queries: [] as { table: string; filters: [string, unknown][] }[],
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (run: typeof handler.run) => {
        handler.run = run;
        return run;
      },
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/services/academy/operation-guard", () => ({
  authorizeTournamentOperation: authorizeTournament,
}));
vi.mock("@/services/events/events.functions", () => ({ authorizeEventAccess: authorizeEvent }));
import "@/services/player/playerDetailsExport.functions";

const context = {
  userId: "organizer",
  supabase: {
    from: (table: string) => {
      const query = { table, filters: [] as [string, unknown][] };
      queries.push(query);
      const builder = {
        select: () => builder,
        eq: (key: string, value: unknown) => {
          query.filters.push([key, value]);
          return builder;
        },
        in: (key: string, value: unknown) => {
          query.filters.push([key, value]);
          return builder;
        },
        is: (key: string, value: unknown) => {
          query.filters.push([key, value]);
          return builder;
        },
        not: () => builder,
        or: () => builder,
        order: () => builder,
        maybeSingle: () => builder,
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(resolve(responses.shift() ?? { data: [], error: null })),
      };
      return builder;
    },
  },
};

beforeEach(() => {
  responses.length = 0;
  queries.length = 0;
  authorizeTournament.mockReset();
  authorizeEvent.mockReset();
});

describe("scoped collected player reads", () => {
  it("exports only selected enrolled players with their tournament's collected answers", async () => {
    responses.push(
      { data: { name: "Under 7", organization_id: "org", event_id: null }, error: null },
      {
        data: [{ player_id: "p1", player: { name: "Aarav", rating: 0, phone: "9221234567" } }],
        error: null,
      },
      {
        data: [
          {
            id: "r1",
            player_id: "p1",
            form_id: "f1",
            answers: { school: "Oak School" },
            parent_registration_id: null,
          },
        ],
        error: null,
      },
      {
        data: [{ form_id: "f1", field_key: "school", label: "School", field_type: "text" }],
        error: null,
      },
    );
    if (!handler.run) throw new Error("Missing export handler");
    const sheet = await handler.run({
      data: { scope: "tournament", id: "t1", selected: ["p1", "foreign-player"] },
      context,
    });
    expect(sheet).toEqual({
      name: "Under 7",
      headers: ["Name", "Phone", "School"],
      rows: [["Aarav", "9221234567", "Oak School"]],
    });
    expect(authorizeTournament).toHaveBeenCalledWith(context, "t1", "players.read");
    expect(queries[1].filters).toContainEqual(["tournament_id", ["t1"]]);
    expect(queries[2].filters).toContainEqual(["tournament_id", ["t1"]]);
  });

  it("authorizes an event even when it has no tournaments and preserves pending registrants", async () => {
    responses.push(
      { data: { name: "Junior Festival", organization_id: "org" }, error: null },
      { data: [], error: null },
      {
        data: [
          {
            id: "r1",
            player_id: null,
            full_name: "Pending Player",
            form_id: null,
            answers: {},
            phone: "9221234567",
          },
        ],
        error: null,
      },
    );
    if (!handler.run) throw new Error("Missing export handler");
    const sheet = await handler.run({
      data: { scope: "event", id: "event1", selected: ["reg:r1"] },
      context,
    });
    expect(authorizeEvent).toHaveBeenCalledWith(context, { id: "event1", organization_id: "org" });
    expect(sheet).toEqual({
      name: "Junior Festival",
      headers: ["Name", "Phone"],
      rows: [["Pending Player", "9221234567"]],
    });
    expect(queries[2].filters).toContainEqual(["event_id", "event1"]);
  });

  it("stops before reading participant details when scope authorization fails", async () => {
    responses.push({ data: { name: "Private Open", organization_id: "org" }, error: null });
    authorizeTournament.mockRejectedValue(new Error("Forbidden"));
    if (!handler.run) throw new Error("Missing export handler");
    await expect(
      handler.run({ data: { scope: "tournament", id: "t1", selected: ["p1"] }, context }),
    ).rejects.toThrow("Forbidden");
    expect(queries).toHaveLength(1);
  });
});
