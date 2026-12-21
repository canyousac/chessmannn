// Public, anonymous ChessManager AI chat endpoint. OpenRouter is called only here
// on the server; the browser never sees the API key.

import { createFileRoute } from "@tanstack/react-router";

import { handleAIChatRequest } from "@/lib/ai/chat-handler.server";

export const Route = createFileRoute("/api/public/ai/chat")({
  server: {
    handlers: {
      POST: ({ request }) => handleAIChatRequest(request),
    },
  },
});
