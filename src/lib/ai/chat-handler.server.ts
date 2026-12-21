// Request handling for POST /api/public/ai/chat, kept separate from the route
// so it can be unit tested.

import { AI_GENERIC_ERROR, aiChatRequestSchema, isEventContext } from "./chat-schema";
import { AI_CHAT_LIMITS } from "./chat-schema";
import { AIServiceError, generateChessReply } from "./openrouter.server";
import { deriveResponseBlocks, type AIToolCallRecord } from "./blocks";
import { createToolExecutor, type SnapshotLoader } from "./tools.server";
import {
  EVENT_SYSTEM_ADDENDUM,
  EVENT_TOOL_DEFINITIONS,
  createEventToolExecutor,
  eventScopeFrom,
  formatEventContext,
  type EventScope,
  type EventTournamentLoader,
} from "./event-tools.server";

/** Resolves a validated event slug to its trusted public scope, or null when not public. */
export type EventScopeLoader = (slug: string) => Promise<EventScope | null>;

const defaultEventLoader: EventScopeLoader = async (slug) => {
  const { loadPublicEventBySlug } = await import("@/services/events/loadPublicEvent.server");
  try {
    const result = await loadPublicEventBySlug(slug);
    return result.state === "online" ? eventScopeFrom(result.snapshot) : null;
  } catch (error) {
    if (error instanceof Error && error.name === "PublicEventNotFound") return null;
    throw error;
  }
};

const defaultEventTournamentLoader: EventTournamentLoader = async (slug) => {
  const { loadPublicTournamentBySlug } =
    await import("@/services/public/loadPublicTournament.server");
  return loadPublicTournamentBySlug(slug);
};

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const defaultLoader: SnapshotLoader = async (id) => {
  const { loadPublicTournamentById } =
    await import("@/services/public/loadPublicTournament.server");
  return loadPublicTournamentById(id);
};

export async function handleAIChatRequest(
  request: Request,
  generate: typeof generateChessReply = generateChessReply,
  load: SnapshotLoader = defaultLoader,
  loadEvent: EventScopeLoader = defaultEventLoader,
  loadEventTournament: EventTournamentLoader = defaultEventTournamentLoader,
): Promise<Response> {
  try {
    const raw = await request.text();
    if (!raw || raw.length > AI_CHAT_LIMITS.maxBodyBytes) {
      return json({ error: "Invalid request." }, raw ? 413 : 400);
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "Invalid request." }, 400);
    }
    const parsed = aiChatRequestSchema.safeParse(body);
    if (!parsed.success) return json({ error: "Invalid request." }, 400);

    const { context } = parsed.data;
    // Presentation capture: the same DTOs the model received, recorded for UI blocks.
    const calls: AIToolCallRecord[] = [];
    const record =
      (execute: (name: string, args: unknown) => Promise<unknown>) =>
      async (name: string, args: unknown) => {
        const result = await execute(name, args);
        calls.push({ name, args, result });
        return result;
      };

    let reply: string;
    if (isEventContext(context)) {
      // Event scope is resolved server-side; the client slug is only a lookup key.
      const scope = await loadEvent(context.eventSlug);
      if (!scope) return json({ error: "This event isn't publicly available." }, 200);
      const tools = record(createEventToolExecutor({ scope, load: loadEventTournament }));
      reply = await generate(parsed.data.messages, {
        tools,
        toolDefinitions: EVENT_TOOL_DEFINITIONS,
        systemContext: `${EVENT_SYSTEM_ADDENDUM}\n\n${formatEventContext(scope)}`,
      });
    } else {
      // Tools are bound server-side to the validated page tournament only.
      const tools = context
        ? record(createToolExecutor({ tournamentId: context.tournamentId, load }))
        : undefined;
      reply = await generate(parsed.data.messages, tools ? { context, tools } : { context });
    }
    const blocks = deriveResponseBlocks(calls);
    return json(blocks.length ? { reply, blocks } : { reply }, 200);
  } catch (error) {
    if (error instanceof AIServiceError) {
      if (error.code === "blocked") {
        return json({ error: "I can't help with that. Try asking a chess question." }, 200);
      }
      console.error("[ai-chat]", error.code);
      return json({ error: AI_GENERIC_ERROR, code: error.code }, 200);
    }
    console.error("[ai-chat] unexpected failure");
    return json({ error: AI_GENERIC_ERROR }, 500);
  }
}
