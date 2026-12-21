import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const chain = {
      middleware: () => chain,
      inputValidator: () => chain,
      handler: (handler: unknown) => handler,
    };
    return chain;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/services/organization/organizations.functions", () => ({
  getCurrentOrganization: async () => ({ id: "org" }),
}));
import { listWorkspaceSubmissions } from "@/services/registration/registrationWorkspace.functions";

type QueryCall = { table: string; filters: [string, unknown][]; columns: string };
const calls: QueryCall[] = [];
const rows = [
  {
    id: "parent",
    player_id: "player",
    parent_registration_id: null,
    tournament_id: "t",
    event_id: "event",
  },
  {
    id: "child",
    player_id: null,
    parent_registration_id: "parent",
    tournament_id: "t",
    event_id: "event",
  },
  {
    id: "pending",
    player_id: null,
    parent_registration_id: null,
    tournament_id: null,
    event_id: "event",
  },
].map((row) => ({
  ...row,
  form_id: "form",
  full_name: row.id,
  email: null,
  status: "pending",
  submitted_at: "2026-10-12",
  registration_number: null,
}));

function from(table: string) {
  const call: QueryCall = { table, filters: [], columns: "" };
  calls.push(call);
  const data =
    table === "registrations"
      ? rows
      : table === "registration_forms"
        ? [{ id: "form", name: "Form" }]
        : table === "tournaments"
          ? [{ id: "t", name: "Under 9", event_id: "event" }]
          : table === "players"
            ? [{ id: "player", avatar_slug: "horse" }]
            : [];
  const chain = {
    select: (columns: string) => {
      call.columns = columns;
      return chain;
    },
    eq: (key: string, value: unknown) => {
      call.filters.push([key, value]);
      return chain;
    },
    in: (key: string, value: unknown) => {
      call.filters.push([key, value]);
      return chain;
    },
    neq: () => chain,
    is: () => chain,
    order: () => chain,
    limit: () => chain,
    then: (resolve: (result: unknown) => unknown) =>
      Promise.resolve({ data, error: null }).then(resolve),
  };
  return chain;
}

describe("workspace entry saved avatars", () => {
  beforeEach(() => {
    calls.length = 0;
  });
  it("reads only linked player slugs in the current organization and inherits parent avatars", async () => {
    const handler = listWorkspaceSubmissions as unknown as (input: {
      context: { supabase: { from: typeof from } };
    }) => Promise<{ id: string; player_id: string | null; avatar_slug: string | null }[]>;
    const result = await handler({ context: { supabase: { from } } });
    expect(result.find((row) => row.id === "child")).toMatchObject({
      player_id: "player",
      avatar_slug: "horse",
    });
    expect(result.find((row) => row.id === "pending")).toMatchObject({
      player_id: null,
      avatar_slug: null,
    });
    expect(calls.find((call) => call.table === "players")).toEqual({
      table: "players",
      columns: "id, avatar_slug",
      filters: [
        ["organization_id", "org"],
        ["id", ["player"]],
      ],
    });
  });
});
