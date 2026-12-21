// Server-only OpenRouter client for ChessManager AI. Never import from client code.

import { AI_CHAT_LIMITS, type AIChatContext, type AIChatRequest } from "./chat-schema";
import { formatPublicContext } from "./context-format.server";
import { CHESSMANAGER_AI_SYSTEM_INSTRUCTION } from "./system-instruction.server";
import { AI_TOOL_DEFINITIONS } from "./tools.server";

export const DEFAULT_OPENROUTER_MODEL = "openrouter/free";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_GROQ_FALLBACK_MODEL = "openai/gpt-oss-20b";
/** Hard cap on provider/model attempts per user request. */
export const MAX_PROVIDER_ATTEMPTS = 3;
const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const TIMEOUT_MS = 25_000;
/** Max model turns that may request tools within one user request. */
export const MAX_TOOL_ROUNDS = 4;
/** Max tool calls executed per model turn. */
const MAX_CALLS_PER_ROUND = 6;
export const TOOL_LIMIT_REPLY =
  "I couldn't finish looking that up. Please try asking a more specific question.";

export type AIErrorCode =
  | "not_configured"
  | "auth"
  | "forbidden"
  | "credits"
  | "not_found"
  | "rate_limited"
  | "timeout"
  | "blocked"
  | "empty"
  | "provider";

export class AIServiceError extends Error {
  constructor(
    readonly code: AIErrorCode,
    readonly status: number,
  ) {
    super(code);
  }
}

/**
 * Provider failures (HTTP 401/402/403/404/408/409/429/5xx, network, timeout) that justify
 * fallback. Content-policy refusals ("blocked") and empty answers never fall back.
 */
const FALLBACK_CODES = new Set<AIErrorCode>([
  "auth",
  "credits",
  "forbidden",
  "not_found",
  "rate_limited",
  "timeout",
  "provider",
]);

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
export type ToolExecutor = (name: string, args: unknown) => Promise<unknown>;

type ToolCall = { id: string; type?: string; function?: { name?: string; arguments?: string } };
type WireMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

/** One OpenAI-compatible chat/completions provider. */
export type AIProvider = {
  name: "openrouter" | "groq";
  endpoint: string;
  apiKey: string;
  model: string;
  headers?: Record<string, string>;
};

export function toChatMessages(
  messages: AIChatRequest["messages"],
  context?: AIChatContext,
  /** Trusted server-built system text (event mode), appended after the base instruction. */
  systemContext?: string,
): WireMessage[] {
  const system = systemContext
    ? `${CHESSMANAGER_AI_SYSTEM_INSTRUCTION}\n\n${systemContext}`
    : context
      ? `${CHESSMANAGER_AI_SYSTEM_INSTRUCTION}\n\n${formatPublicContext(context)}`
      : CHESSMANAGER_AI_SYSTEM_INSTRUCTION;
  return [
    { role: "system", content: system },
    ...messages
      .slice(-AI_CHAT_LIMITS.maxMessages)
      .map((m) => ({ role: m.role, content: m.content }) as WireMessage),
  ];
}

type ChatCompletion = {
  choices?: {
    message?: { content?: unknown; tool_calls?: ToolCall[] };
    finish_reason?: string;
  }[];
};

async function callProvider(
  doFetch: FetchLike,
  provider: AIProvider,
  body: Record<string, unknown>,
): Promise<ChatCompletion | null> {
  const { apiKey, name } = provider;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await doFetch(provider.endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        ...provider.headers,
      },
      body: JSON.stringify({ ...body, model: provider.model }),
      signal: controller.signal,
    });
    console.info(`[ai-chat] provider=${name} model=${provider.model} status=${response.status}`);
    if (!response.ok) {
      // Server-side only; the key is redacted from the logged body.
      const text = (await response.text().catch(() => ""))
        .replaceAll(apiKey, "[redacted]")
        .slice(0, 500);
      console.error(`[ai-chat] provider=${name} error`, response.status, provider.model, text);
      if (response.status === 401) throw new AIServiceError("auth", 401);
      if (response.status === 403) throw new AIServiceError("forbidden", 403);
      if (response.status === 402) throw new AIServiceError("credits", 402);
      if (response.status === 404) throw new AIServiceError("not_found", 404);
      if (response.status === 429) throw new AIServiceError("rate_limited", 429);
      if (response.status === 408) throw new AIServiceError("timeout", 504);
      throw new AIServiceError("provider", 502);
    }
    return (await response.json().catch(() => null)) as ChatCompletion | null;
  } catch (error) {
    if (error instanceof AIServiceError) throw error;
    console.error(
      `[ai-chat] provider=${name} request failed before a response`,
      controller.signal.aborted ? "timeout" : "network",
    );
    throw controller.signal.aborted
      ? new AIServiceError("timeout", 504)
      : new AIServiceError("provider", 502);
  } finally {
    clearTimeout(timer);
  }
}

/** Strip provider-specific extras so tool history is portable across providers. */
function normalizeToolCalls(calls: ToolCall[]): ToolCall[] {
  return calls.map((c, i) => ({
    id: typeof c.id === "string" && c.id ? c.id.slice(0, 64) : `call_${i}`,
    type: "function",
    function: { name: c.function?.name ?? "", arguments: c.function?.arguments ?? "{}" },
  }));
}

function parseArgs(raw: string | undefined): unknown {
  if (!raw || !raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return undefined; // rejected by the executor's strict schema
  }
}

export async function generateChessReply(
  messages: AIChatRequest["messages"],
  options: {
    apiKey?: string;
    model?: string;
    /** Fallback provider key; defaults to GROQ_API_KEY. Pass "" to disable. */
    groqApiKey?: string;
    groqModel?: string;
    /** Second Groq model; defaults to GROQ_FALLBACK_MODEL or gpt-oss-20b. Pass "" to disable. */
    groqFallbackModel?: string;
    fetch?: FetchLike;
    context?: AIChatContext;
    /** Server-bound tool executor; tools are offered only when present. */
    tools?: ToolExecutor;
    /** Tool definitions offered with `tools`; defaults to the tournament tools. */
    toolDefinitions?: readonly unknown[];
    /** Trusted server-built context (event mode); replaces the tournament context block. */
    systemContext?: string;
  } = {},
): Promise<string> {
  const providers: AIProvider[] = [];
  const orKey = (options.apiKey ?? process.env["OPENROUTER_API_KEY"])?.trim();
  if (orKey) {
    providers.push({
      name: "openrouter",
      endpoint: OPENROUTER_ENDPOINT,
      apiKey: orKey,
      model: options.model || process.env["OPENROUTER_MODEL"] || DEFAULT_OPENROUTER_MODEL,
      headers: {
        "http-referer": process.env["APP_BASE_URL"] || "https://chessmanager.in",
        "x-title": "Square AI / ChessManager",
      },
    });
  } else {
    console.error("[ai-chat] OPENROUTER_API_KEY is not available in this server environment");
  }
  const groqKey = (options.groqApiKey ?? process.env["GROQ_API_KEY"])?.trim();
  if (groqKey) {
    providers.push({
      name: "groq",
      endpoint: GROQ_ENDPOINT,
      apiKey: groqKey,
      model: options.groqModel || process.env["GROQ_MODEL"] || DEFAULT_GROQ_MODEL,
    });
    const fallbackModel =
      options.groqFallbackModel ??
      (process.env["GROQ_FALLBACK_MODEL"] || DEFAULT_GROQ_FALLBACK_MODEL);
    if (fallbackModel && fallbackModel !== providers[providers.length - 1]!.model) {
      providers.push({
        name: "groq",
        endpoint: GROQ_ENDPOINT,
        apiKey: groqKey,
        model: fallbackModel,
      });
    }
  }
  providers.splice(MAX_PROVIDER_ATTEMPTS);
  if (providers.length === 0) throw new AIServiceError("not_configured", 503);

  const doFetch: FetchLike = options.fetch ?? ((i, init) => fetch(i, init));
  const wire = toChatMessages(messages, options.context, options.systemContext);
  let active = 0;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const offerTools = !!options.tools && round < MAX_TOOL_ROUNDS;
    const body = {
      messages: wire,
      ...(offerTools
        ? { tools: options.toolDefinitions ?? AI_TOOL_DEFINITIONS, tool_choice: "auto" }
        : {}),
    };

    // Same round, same wire (incl. already-executed tool results): no tool re-runs.
    let data: ChatCompletion | null;
    for (;;) {
      const provider = providers[active]!;
      try {
        data = await callProvider(doFetch, provider, body);
        console.info(`[ai-chat] answered provider=${provider.name} model=${provider.model}`);
        break;
      } catch (error) {
        const next = providers[active + 1];
        if (error instanceof AIServiceError && FALLBACK_CODES.has(error.code) && next) {
          console.warn(
            `[ai-chat] provider=${provider.name} model=${provider.model} code=${error.code}`,
          );
          console.warn(`[ai-chat] fallback provider=${next.name} model=${next.model}`);
          active++;
          continue;
        }
        throw error;
      }
    }

    const choice = data?.choices?.[0];
    if (choice?.finish_reason === "content_filter") throw new AIServiceError("blocked", 422);
    const calls = choice?.message?.tool_calls ?? [];

    if (calls.length > 0) {
      if (!options.tools || !offerTools) return TOOL_LIMIT_REPLY;
      const batch = normalizeToolCalls(calls.slice(0, MAX_CALLS_PER_ROUND));
      const content = choice?.message?.content;
      wire.push({
        role: "assistant",
        content: typeof content === "string" ? content : null,
        tool_calls: batch,
      });
      for (const call of batch) {
        const name = call.function?.name ?? "";
        let result: unknown;
        try {
          result = await options.tools(name, parseArgs(call.function?.arguments));
        } catch {
          result = { error: "The requested tournament information is temporarily unavailable." };
        }
        wire.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
      }
      continue;
    }

    const content = choice?.message?.content;
    const text = typeof content === "string" ? content.trim() : "";
    if (!text) throw new AIServiceError("empty", 502);
    return text;
  }
  return TOOL_LIMIT_REPLY;
}
