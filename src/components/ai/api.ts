// Real responder: calls the ChessManager server endpoint (never the AI provider directly).

import { AI_GENERIC_ERROR, type AIChatResponse } from "@/lib/ai/chat-schema";

import { isEventAIContext, type ChessManagerAIResponder } from "./types";

export const apiResponder: ChessManagerAIResponder = async ({ history, context }) => {
  const response = await fetch("/api/public/ai/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages: history.slice(-20).map(({ role, content }) => ({ role, content })),
      context: isEventAIContext(context)
        ? {
            contextType: "event",
            eventSlug: context.eventSlug,
            eventName: context.eventName.slice(0, 160) || undefined,
          }
        : {
            tournamentId: context.tournamentId,
            tournamentName: context.tournamentName?.slice(0, 160) || undefined,
            currentPage: context.currentPage,
          },
    }),
  });
  const data = (await response.json().catch(() => null)) as AIChatResponse | null;
  if (!response.ok || !data || !("reply" in data)) {
    throw new Error(data && "error" in data ? data.error : AI_GENERIC_ERROR);
  }
  return { reply: data.reply, blocks: Array.isArray(data.blocks) ? data.blocks : undefined };
};
