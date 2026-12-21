import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { handleAIChatRequest } from "@/lib/ai/chat-handler.server";
import { AIServiceError, generateChessReply } from "@/lib/ai/openrouter.server";
import { CHESSMANAGER_AI_SYSTEM_INSTRUCTION } from "@/lib/ai/system-instruction.server";

const post = (body: unknown) =>
  new Request("http://x/api/public/ai/chat", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("AI chat validation", () => {
  const generate = vi.fn(async () => "ok");
  it("rejects empty, malformed and oversized requests", async () => {
    expect((await handleAIChatRequest(post(""), generate)).status).toBe(400);
    expect((await handleAIChatRequest(post("{nope"), generate)).status).toBe(400);
    expect((await handleAIChatRequest(post({ messages: [] }), generate)).status).toBe(400);
    expect(
      (await handleAIChatRequest(post({ messages: [{ role: "system", content: "x" }] }), generate))
        .status,
    ).toBe(400);
    expect(
      (await handleAIChatRequest(post({ messages: [{ role: "user", content: "   " }] }), generate))
        .status,
    ).toBe(400);
    expect(
      (
        await handleAIChatRequest(
          post({ messages: [{ role: "user", content: "a".repeat(2001) }] }),
          generate,
        )
      ).status,
    ).toBe(400);
    expect(generate).not.toHaveBeenCalled();
  });

  it("returns a reply and hides provider errors", async () => {
    const ok = await handleAIChatRequest(
      post({ messages: [{ role: "user", content: "Hi" }] }),
      generate,
    );
    expect(await ok.json()).toEqual({ reply: "ok" });
    const failing = vi.fn(async () => {
      throw new AIServiceError("provider", 502);
    });
    const res = await handleAIChatRequest(
      post({ messages: [{ role: "user", content: "Hi" }] }),
      failing,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      error: "Something went wrong. Please try again.",
      code: "provider",
    });
  });
});

describe("OpenRouter service", () => {
  it("passes system instruction and history, and returns text", async () => {
    const generateContent = vi.fn(
      async (_u: string, _i: RequestInit) =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: " A fork attacks two pieces. " } }] }),
        ),
    );
    const reply = await generateChessReply(
      [
        { role: "user", content: "What is castling?" },
        { role: "assistant", content: "Castling is..." },
        { role: "user", content: "Why is it useful?" },
      ],
      { apiKey: "test-key", model: "m", fetch: generateContent },
    );
    expect(reply).toBe("A fork attacks two pieces.");
    const call = JSON.parse(generateContent.mock.calls[0]![1].body as string) as {
      model: string;
      messages: { role: string; content: string }[];
    };
    expect(call.model).toBe("m");
    expect(call.messages[0]).toEqual({
      role: "system",
      content: CHESSMANAGER_AI_SYSTEM_INSTRUCTION,
    });
    expect(call.messages.map((c) => c.role)).toEqual(["system", "user", "assistant", "user"]);
  });

  it("fails safely without an API key", async () => {
    await expect(
      generateChessReply([{ role: "user", content: "x" }], { apiKey: "" }),
    ).rejects.toMatchObject({
      code: "not_configured",
    });
  });
});

describe("security", () => {
  it("client components never reference the provider key or endpoint", () => {
    const dir = join(process.cwd(), "src/components/ai");
    for (const file of readdirSync(dir)) {
      const src = readFileSync(join(dir, file), "utf8");
      expect(src).not.toMatch(
        /OPENROUTER_API_KEY|GROQ_API_KEY|GEMINI_API_KEY|openrouter\.ai|groq\.com|\.server"/,
      );
    }
    expect(readFileSync(join(process.cwd(), "src/lib/ai/chat-schema.ts"), "utf8")).not.toMatch(
      /OPENROUTER_API_KEY|GEMINI_API_KEY|openrouter\.ai/,
    );
  });
});
