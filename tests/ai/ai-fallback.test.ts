import { describe, expect, it, vi } from "vitest";

import { generateChessReply } from "@/lib/ai/openrouter.server";
import { CHESSMANAGER_AI_SYSTEM_INSTRUCTION } from "@/lib/ai/system-instruction.server";
import {
  AI_TOOL_DEFINITIONS,
  createToolExecutor,
  type SnapshotLoader,
} from "@/lib/ai/tools.server";
import type { PublicTournamentSnapshot } from "@/services/public/public.types";

const OR_KEY = "or-secret-key";
const GROQ_KEY = "groq-secret-key";

const ok = (message: Record<string, unknown>) =>
  new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
const text = (t: string) => ok({ content: t });
const toolCall = (name: string, args = "{}", id = "c1") =>
  ok({
    content: null,
    tool_calls: [{ id, type: "function", function: { name, arguments: args } }],
  });

type Step = Response | Error | ((body: Record<string, unknown>) => Response);
function fakeFetch(or: Step[], groq: Step[]) {
  const bodies: { provider: string; body: Record<string, unknown> }[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const provider = url.includes("groq.com") ? "groq" : "openrouter";
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    bodies.push({ provider, body: structuredClone(body) });
    const step = (provider === "groq" ? groq : or).shift();
    if (!step) throw new Error("unexpected call");
    if (step instanceof Error) throw step;
    return typeof step === "function" ? step(body) : step;
  });
  return { fn, bodies, calls: (p: string) => bodies.filter((b) => b.provider === p).length };
}

const opts = (fetch: ReturnType<typeof fakeFetch>["fn"], extra = {}) => ({
  apiKey: OR_KEY,
  groqApiKey: GROQ_KEY,
  fetch,
  ...extra,
});
const q = [{ role: "user" as const, content: "Who is leading?" }];

function snapshot(id: string): PublicTournamentSnapshot {
  return {
    tournament: {
      id,
      name: "Alpha Open",
      slug: "alpha",
      num_rounds: 5,
      pairing_system: "dutch",
      status: "in_progress",
      current_round: 1,
      tiebreak_order: ["buchholz"],
      player_fields: ["rating"],
      created_at: "",
      updated_at: "",
      description: null,
      event: null,
      organizer_email: "boss@x.com",
    },
    players: [
      {
        id: "p1",
        name: "Siva Kumar",
        rating: 1800,
        seed: 1,
        is_active: true,
        email: "siva@x.com",
        phone: "999",
      },
      { id: "p2", name: "Asha Rao", rating: 1700, seed: 2, is_active: true },
      { id: "p3", name: "Byron Bye", rating: 1600, seed: 3, is_active: true },
    ],
    rounds: [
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
            white_name: "Siva Kumar",
            black_name: "Asha Rao",
            white_registration_number: null,
            black_registration_number: null,
            is_bye: false,
            result_code: "1-0",
            white_score: 1,
          },
          {
            board_number: 2,
            white_player_id: "p3",
            black_player_id: null,
            white_name: "Byron Bye",
            black_name: null,
            white_registration_number: null,
            black_registration_number: null,
            is_bye: true,
            result_code: null,
            white_score: 1,
          },
        ],
      },
    ],
    fetched_at: "",
    standings: {
      rows: [
        {
          rank: 1,
          player_id: "p1",
          name: "Siva Kumar",
          rating: 1800,
          score: 1,
          gamesPlayed: 1,
          wins: 1,
          draws: 0,
          losses: 0,
          byes: 0,
          whiteGames: 1,
          blackGames: 0,
          tiebreaks: { buchholz: 0 },
          rank_group: 1,
        },
        {
          rank: 2,
          player_id: "p3",
          name: "Byron Bye",
          rating: 1600,
          score: 1,
          gamesPlayed: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          byes: 1,
          whiteGames: 0,
          blackGames: 0,
          tiebreaks: { buchholz: 0 },
          rank_group: 1,
        },
        {
          rank: 3,
          player_id: "p2",
          name: "Asha Rao",
          rating: 1700,
          score: 0,
          gamesPlayed: 1,
          wins: 0,
          draws: 0,
          losses: 1,
          byes: 0,
          whiteGames: 0,
          blackGames: 1,
          tiebreaks: { buchholz: 1 },
          rank_group: 3,
        },
      ],
      tiebreakOrder: ["buchholz"],
      roundsCounted: 1,
    },
    crossTable: {},
  } as unknown as PublicTournamentSnapshot;
}

const loader = (): SnapshotLoader =>
  vi.fn(async (id: string) =>
    id === "A"
      ? { state: "online" as const, snapshot: snapshot("A") }
      : { state: "offline" as const },
  );

describe("provider fallback triggers", () => {
  it("OpenRouter success never calls Groq and keeps the request shape", async () => {
    const f = fakeFetch([text("OR answer")], []);
    expect(await generateChessReply(q, opts(f.fn))).toBe("OR answer");
    expect(f.calls("groq")).toBe(0);
    expect(f.fn.mock.calls[0]![0]).toContain("openrouter.ai");
    expect(f.bodies[0]!.body["model"]).toBe("openrouter/free");
  });

  it.each([401, 402, 403, 404, 429, 500, 502, 503, 504])(
    "OpenRouter %s → Groq answer",
    async (status) => {
      const f = fakeFetch(
        [new Response("Rate limit exceeded: free-models-per-day", { status })],
        [text("Groq answer")],
      );
      expect(await generateChessReply(q, opts(f.fn))).toBe("Groq answer");
      expect(f.calls("groq")).toBe(1);
    },
  );

  it("network failure → Groq", async () => {
    const f = fakeFetch([new TypeError("fetch failed")], [text("Groq answer")]);
    expect(await generateChessReply(q, opts(f.fn))).toBe("Groq answer");
  });

  it("both fail → safe error, each tried once", async () => {
    const f = fakeFetch([new Response("", { status: 429 })], [new Response("", { status: 503 })]);
    await expect(generateChessReply(q, opts(f.fn))).rejects.toMatchObject({ code: "provider" });
    expect(f.fn).toHaveBeenCalledTimes(3);
  });

  it("no Groq key keeps OpenRouter-only behavior", async () => {
    const f = fakeFetch([new Response("", { status: 429 })], []);
    await expect(generateChessReply(q, opts(f.fn, { groqApiKey: "" }))).rejects.toMatchObject({
      code: "rate_limited",
    });
  });
});

describe("fallback with tools", () => {
  const exec = () => createToolExecutor({ tournamentId: "A", load: loader() });

  it("Groq calls get_public_standings with the same tools and system prompt", async () => {
    let toolResult = "";
    const f = fakeFetch(
      [new Response("", { status: 429 })],
      [
        toolCall("get_public_standings"),
        (body) => {
          const msgs = body["messages"] as { role: string; content: string }[];
          toolResult = msgs.at(-1)!.content;
          return text("Siva Kumar leads with 1 point.");
        },
      ],
    );
    const reply = await generateChessReply(q, opts(f.fn, { tools: exec() }));
    expect(reply).toBe("Siva Kumar leads with 1 point.");
    expect(toolResult).toContain("Siva Kumar");
    expect(toolResult).not.toMatch(/siva@x\.com|999|boss@x\.com/);
    const groqBody = f.bodies.find((b) => b.provider === "groq")!.body;
    expect(groqBody["tools"]).toEqual(AI_TOOL_DEFINITIONS);
    expect((groqBody["messages"] as { content: string }[])[0]!.content).toBe(
      CHESSMANAGER_AI_SYSTEM_INSTRUCTION,
    );
  });

  it("Groq results keep White/Black notation and byes", async () => {
    let toolResult = "";
    const f = fakeFetch(
      [new Response("", { status: 500 })],
      [
        toolCall("get_public_results", '{"roundNumber":1}'),
        (body) => {
          toolResult = (body["messages"] as { content: string }[]).at(-1)!.content;
          return text("done");
        },
      ],
    );
    await generateChessReply(q, opts(f.fn, { tools: exec() }));
    const r = JSON.parse(toolResult) as Record<string, unknown>;
    expect(JSON.stringify(r)).toContain("1-0");
    expect(JSON.stringify(r)).toContain('"type":"bye"');
    expect(JSON.stringify(r)).toContain("Byron Bye");
  });

  it("mid-loop failure switches provider without re-running tools", async () => {
    const tools = vi.fn(exec());
    const f = fakeFetch(
      [toolCall("get_public_standings", "{}", "or-123"), new Response("", { status: 429 })],
      [text("Groq final")],
    );
    expect(await generateChessReply(q, opts(f.fn, { tools }))).toBe("Groq final");
    expect(tools).toHaveBeenCalledTimes(1);
    const msgs = f.bodies.find((b) => b.provider === "groq")!.body["messages"] as {
      role: string;
      tool_call_id?: string;
      tool_calls?: unknown[];
    }[];
    expect(msgs.map((m) => m.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(msgs[3]!.tool_call_id).toBe("or-123");
  });

  it("model cannot choose the tournament", async () => {
    const load = loader();
    const f = fakeFetch(
      [new Response("", { status: 429 })],
      [
        toolCall("get_public_standings", '{"tournamentId":"B"}'),
        (body) => {
          expect((body["messages"] as { content: string }[]).at(-1)!.content).toContain(
            "Invalid tool arguments",
          );
          return text("x");
        },
      ],
    );
    await generateChessReply(
      q,
      opts(f.fn, { tools: createToolExecutor({ tournamentId: "A", load }) }),
    );
    expect(load).not.toHaveBeenCalledWith("B");
  });
});

describe("history and secrets", () => {
  it("conversation history survives fallback", async () => {
    const f = fakeFetch([new Response("", { status: 429 })], [text("ok")]);
    await generateChessReply(
      [
        { role: "user", content: "What is a fork?" },
        { role: "assistant", content: "A fork attacks two pieces." },
        { role: "user", content: "Why are knights good at forks?" },
      ],
      opts(f.fn),
    );
    const msgs = f.bodies[1]!.body["messages"] as { role: string; content: string }[];
    expect(msgs.map((m) => m.content).slice(1)).toEqual([
      "What is a fork?",
      "A fork attacks two pieces.",
      "Why are knights good at forks?",
    ]);
  });

  it("keys never appear in logs or request bodies", async () => {
    const logs: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((k) =>
      vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.join(" "))),
    );
    const f = fakeFetch(
      [new Response(`bad key ${OR_KEY}`, { status: 401 })],
      [new Response(`bad key ${GROQ_KEY}`, { status: 401 })],
    );
    await expect(generateChessReply(q, opts(f.fn))).rejects.toBeTruthy();
    spies.forEach((s) => s.mockRestore());
    const all = logs.join("\n") + JSON.stringify(f.bodies);
    expect(all).not.toContain(OR_KEY);
    expect(all).not.toContain(GROQ_KEY);
    expect(logs.join("\n")).toContain("fallback provider=groq model=openai/gpt-oss-120b");
  });
});

describe("multi-model Groq failover", () => {
  const groqModel = (b: { body: Record<string, unknown> }) => b.body["model"];

  it("defaults never use the retired llama model", async () => {
    const f = fakeFetch([new Response("", { status: 429 })], [text("ok")]);
    await generateChessReply(q, opts(f.fn));
    expect(f.bodies.map(groqModel)).toEqual(["openrouter/free", "openai/gpt-oss-120b"]);
  });

  it.each([408, 409, 503, 504])("OpenRouter %s → Groq 120B", async (status) => {
    const f = fakeFetch([new Response("", { status })], [text("ok")]);
    expect(await generateChessReply(q, opts(f.fn))).toBe("ok");
    expect(groqModel(f.bodies[1]!)).toBe("openai/gpt-oss-120b");
  });

  it("OpenRouter timeout → Groq 120B", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const f = fakeFetch([abort], [text("ok")]);
    expect(await generateChessReply(q, opts(f.fn))).toBe("ok");
  });

  it("OpenRouter and Groq 120B fail → Groq 20B answers", async () => {
    const f = fakeFetch(
      [new Response("", { status: 429 })],
      [new Response("", { status: 503 }), text("20B answer")],
    );
    expect(await generateChessReply(q, opts(f.fn))).toBe("20B answer");
    expect(f.bodies.map(groqModel)).toEqual([
      "openrouter/free",
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
    ]);
  });

  it("all three fail → safe error after exactly 3 attempts", async () => {
    const f = fakeFetch(
      [new Response("", { status: 500 })],
      [new Response("", { status: 503 }), new Response("", { status: 502 })],
    );
    await expect(generateChessReply(q, opts(f.fn))).rejects.toMatchObject({ code: "provider" });
    expect(f.fn).toHaveBeenCalledTimes(3);
  });

  it("content-policy refusal does not fall back", async () => {
    const f = fakeFetch(
      [
        new Response(
          JSON.stringify({ choices: [{ finish_reason: "content_filter", message: {} }] }),
        ),
      ],
      [text("never")],
    );
    await expect(generateChessReply(q, opts(f.fn))).rejects.toMatchObject({ code: "blocked" });
    expect(f.calls("groq")).toBe(0);
  });

  it("Groq 20B receives the same tools after a mid-loop failure", async () => {
    const f = fakeFetch(
      [toolCall("get_public_standings")],
      [new Response("", { status: 503 }), new Response("", { status: 429 })],
    );
    const tools = vi.fn(async () => ({ leader: "A" }));
    await expect(generateChessReply(q, opts(f.fn, { tools }))).rejects.toBeTruthy();
    expect(tools).toHaveBeenCalledTimes(1);
    for (const b of f.bodies.slice(1)) {
      expect(b.body["tools"]).toEqual(AI_TOOL_DEFINITIONS);
      expect((b.body["messages"] as { role: string }[]).some((m) => m.role === "tool")).toBe(true);
    }
  });
});
