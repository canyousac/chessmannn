// Square AI on the public event page: event scope, tournament selection,
// comparisons, suggestions and isolation from tournament-level behaviour.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { deriveResponseBlocks } from "@/lib/ai/blocks";
import { handleAIChatRequest, type EventScopeLoader } from "@/lib/ai/chat-handler.server";
import {
  EVENT_TOOL_DEFINITIONS,
  createEventToolExecutor,
  eventScopeFrom,
  eventSummaryDTO,
  resolveEventTournament,
  type EventScope,
} from "@/lib/ai/event-tools.server";
import { generateChessReply, toChatMessages } from "@/lib/ai/openrouter.server";
import { AI_TOOL_DEFINITIONS } from "@/lib/ai/tools.server";
import {
  getEventSuggestions,
  INITIAL_SUGGESTIONS,
  getContextualSuggestions,
} from "@/components/ai/suggestions";
import type { ChessManagerAIMessage } from "@/components/ai/types";
import type { PublicEventSnapshot } from "@/services/events/events.types";
import type {
  PublicTournamentResult,
  PublicTournamentSnapshot,
} from "@/services/public/public.types";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

const SCOPE: EventScope = {
  slug: "men-champion-ship",
  name: "Men Championship",
  status: "published",
  startDate: "2026-10-01",
  endDate: "2026-10-03",
  venue: "Chennai, IND",
  tournaments: [
    {
      name: "BlitZing Open",
      slug: "blitzing-open",
      status: "in_progress",
      totalRounds: 5,
      currentRound: 2,
      playerCount: 12,
    },
    {
      name: "Kingsman",
      slug: "kingsman",
      status: "completed",
      totalRounds: 4,
      currentRound: 4,
      playerCount: 8,
    },
  ],
};

function snap(
  id: string,
  name: string,
  eventSlug: string | null,
  opts: { leader: string; standings?: boolean; rounds?: boolean },
): PublicTournamentSnapshot {
  const row = (rank: number, n: string, score: number) => ({
    rank,
    name: n,
    score,
    gamesPlayed: 2,
    wins: score,
    draws: 0,
    losses: 2 - score,
    rating: 1800,
    tiebreaks: { buchholz: 1 },
  });
  return {
    tournament: {
      id,
      name,
      slug: id,
      num_rounds: 5,
      pairing_system: "dutch",
      status: "in_progress",
      current_round: 1,
      tiebreak_order: ["buchholz"],
      player_fields: ["rating"],
      created_at: "",
      updated_at: "",
      description: null,
      event: eventSlug ? { name: "Men Championship", slug: eventSlug, description: null } : null,
    },
    players: [
      {
        id: "p1",
        name: opts.leader,
        rating: 1800,
        federation: null,
        club_name: null,
        seed: 1,
        is_active: true,
        registration_number: null,
      },
    ],
    rounds:
      opts.rounds === false
        ? []
        : [
            {
              round_number: 1,
              status: "completed",
              published_at: "x",
              completed_at: "x",
              is_scored: true,
              pairings: [
                {
                  board_number: 1,
                  white_player_id: "p1",
                  black_player_id: "p2",
                  white_name: opts.leader,
                  black_name: "Other",
                  white_registration_number: null,
                  black_registration_number: null,
                  is_bye: false,
                  result_code: "0-1",
                  white_score: 0,
                },
                {
                  board_number: 2,
                  white_player_id: "p3",
                  black_player_id: null,
                  white_name: "Bye Player",
                  black_name: null,
                  white_registration_number: null,
                  black_registration_number: null,
                  is_bye: true,
                  result_code: "bye",
                  white_score: 1,
                },
              ],
            },
          ],
    standings: {
      roundsCounted: 1,
      tiebreakOrder: ["buchholz"],
      rows: opts.standings === false ? [] : [row(1, opts.leader, 2), row(2, "Other", 1)],
    },
  } as unknown as PublicTournamentSnapshot;
}

const loader = (map: Record<string, PublicTournamentSnapshot>) =>
  vi.fn(async (slug: string): Promise<PublicTournamentResult> => {
    const s = map[slug];
    if (!s) throw new Error("not loaded");
    return { state: "online", snapshot: s };
  });

const twoTournaments = () =>
  loader({
    "blitzing-open": snap("t-blitz", "BlitZing Open", SCOPE.slug, { leader: "Arjun" }),
    kingsman: snap("t-king", "Kingsman", SCOPE.slug, { leader: "Arjun" }),
  });

const post = (body: unknown) =>
  new Request("http://x/api/public/ai/chat", { method: "POST", body: JSON.stringify(body) });

const msg = (role: "user" | "assistant", content: string): ChessManagerAIMessage => ({
  id: content,
  role,
  content,
});

describe("1. launcher on the public event page", () => {
  it("renders the shared Square AI chat with event context", () => {
    const page = read("src/routes/event.$slug.tsx");
    expect(page).toContain("<ChessManagerAIChat");
    expect(page).toContain('contextType: "event"');
    expect(page.match(/<ChessManagerAIChat/g)).toHaveLength(1);
    expect(read("src/components/ai/ChessManagerAIChat.tsx")).toContain(
      "Event & tournament assistant",
    );
  });
});

describe("2. server-side event validation", () => {
  it("rejects unknown fields and bad slugs, and refuses non-public events", async () => {
    const generate = vi.fn();
    const bad = await handleAIChatRequest(
      post({
        messages: [{ role: "user", content: "hi" }],
        context: { contextType: "event", eventSlug: "x", tournamentIds: ["t"] },
      }),
      generate,
    );
    expect(bad.status).toBe(400);
    const badSlug = await handleAIChatRequest(
      post({
        messages: [{ role: "user", content: "hi" }],
        context: { contextType: "event", eventSlug: "../x" },
      }),
      generate,
    );
    expect(badSlug.status).toBe(400);
    const missing: EventScopeLoader = async () => null;
    const res = await handleAIChatRequest(
      post({
        messages: [{ role: "user", content: "hi" }],
        context: { contextType: "event", eventSlug: "nope" },
      }),
      generate,
      undefined,
      missing,
    );
    expect(await res.json()).toEqual({ error: "This event isn't publicly available." });
    expect(generate).not.toHaveBeenCalled();
  });

  it("uses the server-resolved event name, not the client-supplied one", async () => {
    const generate = vi.fn(async () => "ok");
    await handleAIChatRequest(
      post({
        messages: [{ role: "user", content: "hi" }],
        context: { contextType: "event", eventSlug: SCOPE.slug, eventName: "Fake Event" },
      }),
      generate as never,
      undefined,
      async () => SCOPE,
      twoTournaments(),
    );
    const opts = (
      generate.mock.calls[0] as unknown as [
        unknown,
        { systemContext: string; toolDefinitions: unknown },
      ]
    )[1];
    expect(opts.systemContext).toContain('"Men Championship"');
    expect(opts.systemContext).not.toContain("Fake Event");
    expect(opts.toolDefinitions).toBe(EVENT_TOOL_DEFINITIONS);
  });
});

describe("3. event summary is public-only", () => {
  it("drops contact email, website and ids", () => {
    const snapshot = {
      event: {
        id: "e1",
        name: "Men Championship",
        slug: SCOPE.slug,
        description: null,
        venue: "Hall",
        city: "Chennai",
        country: "IND",
        start_date: null,
        end_date: null,
        website: "https://x",
        contact_email: "boss@x.com",
        status: "published",
        created_at: "",
        updated_at: "",
      },
      sections: [
        {
          name: "BlitZing Open",
          slug: "blitzing-open",
          status: "in_progress",
          is_public: true,
          num_rounds: 5,
          current_round: 2,
          player_count: 12,
          venue: null,
          start_date: null,
          end_date: null,
        },
      ],
      fetched_at: "",
    } as unknown as PublicEventSnapshot;
    const json = JSON.stringify(eventSummaryDTO(eventScopeFrom(snapshot)));
    expect(json).toContain("BlitZing Open");
    expect(json).not.toMatch(/boss@x\.com|https:\/\/x|"e1"|slug/);
  });
});

describe("4–5. tournament selection is scoped to the event", () => {
  it("queries a tournament in the event by name", async () => {
    const load = twoTournaments();
    const exec = createEventToolExecutor({ scope: SCOPE, load });
    const r = (await exec("get_public_standings", { tournament: "blitzing open", limit: 1 })) as {
      tournament: string;
      rows: { name: string }[];
    };
    expect(r.tournament).toBe("BlitZing Open");
    expect(r.rows[0]!.name).toBe("Arjun");
    expect(load).toHaveBeenCalledWith("blitzing-open");
  });

  it("refuses tournaments outside the event and never loads them", async () => {
    const load = twoTournaments();
    const exec = createEventToolExecutor({ scope: SCOPE, load });
    const r = (await exec("get_public_standings", { tournament: "Rapid Masters" })) as {
      error: string;
    };
    expect(r.error).toMatch(/not part of this event/);
    const byId = (await exec("get_public_standings", {
      tournament: "x",
      tournamentId: "t-other",
    })) as { error: string };
    expect(byId.error).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
  });

  it("rejects a loaded tournament that does not belong to the event", async () => {
    const load = loader({
      "blitzing-open": snap("t-blitz", "BlitZing Open", "another-event", { leader: "A" }),
    });
    const exec = createEventToolExecutor({ scope: SCOPE, load });
    expect(await exec("get_public_rounds", { tournament: "BlitZing Open" })).toHaveProperty(
      "error",
    );
  });

  it("asks for clarification when the name is ambiguous", () => {
    const scope = {
      ...SCOPE,
      tournaments: [
        ...SCOPE.tournaments,
        { ...SCOPE.tournaments[0]!, name: "BlitZing Open U12", slug: "b12" },
      ],
    };
    const r = resolveEventTournament(scope, "blitzing");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.tournaments).toHaveLength(2);
  });

  it("tool definitions never accept a tournament id", () => {
    expect(JSON.stringify(EVENT_TOOL_DEFINITIONS)).not.toMatch(/tournamentId/i);
  });
});

describe("6–7. comparisons and player identity", () => {
  it("keeps one labelled block per tournament, even with the same player name", async () => {
    const exec = createEventToolExecutor({ scope: SCOPE, load: twoTournaments() });
    const calls = [];
    for (const t of ["BlitZing Open", "Kingsman"]) {
      const args = { tournament: t, limit: 1 };
      calls.push({
        name: "get_public_standings",
        args,
        result: await exec("get_public_standings", args),
      });
    }
    const blocks = deriveResponseBlocks(calls);
    expect(blocks.map((b) => b.section)).toEqual(["BlitZing Open", "Kingsman"]);
    expect(blocks.every((b) => b.kind === "standings" && b.rows[0]!.name === "Arjun")).toBe(true);
  });
});

describe("8–9. missing data is not fabricated", () => {
  it("reports missing standings and rounds as empty/unavailable", async () => {
    const load = loader({
      kingsman: snap("t-king", "Kingsman", SCOPE.slug, {
        leader: "A",
        standings: false,
        rounds: false,
      }),
    });
    const exec = createEventToolExecutor({ scope: SCOPE, load });
    const st = (await exec("get_public_standings", { tournament: "Kingsman" })) as {
      rows: unknown[];
    };
    expect(st.rows).toEqual([]);
    const pr = (await exec("get_public_pairings", { tournament: "Kingsman", roundNumber: 3 })) as {
      available: boolean;
    };
    expect(pr.available).toBe(false);
    const rs = (await exec("get_public_results", { tournament: "Kingsman", roundNumber: 2 })) as {
      available: boolean;
    };
    expect(rs.available).toBe(false);
  });
});

describe("10–12. event suggestions", () => {
  const tournaments = SCOPE.tournaments.map(({ name, status }) => ({ name, status }));
  it("starts with event starters and updates after each question", () => {
    expect(getEventSuggestions({ conversationHistory: [], tournaments })).toEqual([
      "Summarize this event",
      "Which tournaments are running?",
      "Which tournament has the most players?",
    ]);
    const afterSummary = getEventSuggestions({
      conversationHistory: [msg("user", "Summarize this event"), msg("assistant", "...")],
      tournaments,
    });
    expect(afterSummary).toEqual([
      "Which tournaments are still running?",
      "Who is leading in BlitZing Open?",
      "Show Kingsman's final standings",
    ]);
    const afterLeader = getEventSuggestions({
      conversationHistory: [msg("user", "Who is leading in BlitZing Open?")],
      tournaments,
    });
    expect(afterLeader).toEqual([
      "Who does the leader play next?",
      "Show BlitZing Open's standings",
      "Compare the tournament leaders",
    ]);
    const afterCompare = getEventSuggestions({
      conversationHistory: [msg("user", "Compare the leaders")],
      tournaments,
    });
    expect(afterCompare).toEqual([
      "Show the full standings for both tournaments",
      "Which tournament has more players?",
      "Which tournaments have finished?",
    ]);
  });

  it("never repeats the latest question or names tournaments outside the event", () => {
    const out = getEventSuggestions({
      conversationHistory: [msg("user", "Which tournaments are running?")],
      tournaments,
    });
    expect(out).not.toContain("Which tournaments are running?");
    for (const s of out) expect(s).not.toMatch(/Rapid/);
  });

  it("resets when the event changes", () => {
    const chat = read("src/components/ai/ChessManagerAIChat.tsx");
    expect(chat).toMatch(/event:\$\{context\.eventSlug\}/);
    expect(chat).toMatch(/\[scopeKey\]/);
    expect(read("src/routes/event.$slug.tsx")).toMatch(/<ChessManagerAIChat\s+key=\{event\.slug\}/);
  });
});

describe("13. tournament-level Square AI unchanged", () => {
  it("keeps tournament starters, tools and context", () => {
    expect(getContextualSuggestions({ conversationHistory: [] })).toEqual(INITIAL_SUGGESTIONS);
    const wire = toChatMessages([{ role: "user", content: "hi" }], {
      tournamentId: "t1",
      tournamentName: "Open",
    });
    expect(wire[0]!.content).toContain('Tournament: "Open"');
    expect(wire[0]!.content).not.toContain("Event mode");
    expect(JSON.stringify(AI_TOOL_DEFINITIONS)).not.toContain('tournament":{');
  });
});

describe("14. provider fallback keeps event context", () => {
  it("sends the same event system text and tools to every provider", async () => {
    const bodies: { messages: { content: string }[]; tools?: unknown }[] = [];
    let n = 0;
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      if (n++ === 0) return new Response("busy", { status: 429 });
      return new Response(JSON.stringify({ choices: [{ message: { content: "Hi" } }] }), {
        status: 200,
      });
    });
    const reply = await generateChessReply([{ role: "user", content: "Summarize" }], {
      apiKey: "or",
      groqApiKey: "gq",
      fetch: fetchFn as never,
      tools: async () => ({}),
      toolDefinitions: EVENT_TOOL_DEFINITIONS,
      systemContext: "Event mode test context",
    });
    expect(reply).toBe("Hi");
    expect(bodies).toHaveLength(2);
    for (const b of bodies) {
      expect(b.messages[0]!.content).toContain("Event mode test context");
      expect(b.tools).toEqual(EVENT_TOOL_DEFINITIONS);
    }
  });
});

describe("15. result and bye semantics", () => {
  it("keeps 0-1 and byes intact through the event scope", async () => {
    const exec = createEventToolExecutor({ scope: SCOPE, load: twoTournaments() });
    const r = (await exec("get_public_results", { tournament: "Kingsman", roundNumber: 1 })) as {
      rounds: {
        games: { result: string; winner: string }[];
        byes: { type: string; player: string }[];
      }[];
    };
    expect(r.rounds[0]!.games[0]).toMatchObject({ result: "0-1", winner: "Other" });
    expect(r.rounds[0]!.byes[0]).toMatchObject({ type: "bye", player: "Bye Player" });
  });
});
