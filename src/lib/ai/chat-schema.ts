// Shared request/response contract for POST /api/public/ai/chat.
// Browser-safe: no secrets, no provider SDK.

import { z } from "zod";

import type { AIResponseBlock } from "./blocks";

export const AI_CHAT_LIMITS = {
  maxMessages: 20,
  maxMessageChars: 2000,
  maxBodyBytes: 64 * 1024,
  maxTournamentIdChars: 64,
  maxTournamentNameChars: 160,
} as const;

export const AI_PUBLIC_PAGES = ["standings", "pairings", "players"] as const;
export type AIPublicPage = (typeof AI_PUBLIC_PAGES)[number];

/** Public, non-sensitive context about the page the visitor is viewing. */
export const aiChatContextSchema = z
  .object({
    tournamentId: z
      .string()
      .trim()
      .min(1)
      .max(AI_CHAT_LIMITS.maxTournamentIdChars)
      .regex(/^[A-Za-z0-9_-]+$/),
    tournamentName: z.string().trim().min(1).max(AI_CHAT_LIMITS.maxTournamentNameChars).optional(),
    currentPage: z.enum(AI_PUBLIC_PAGES).optional(),
  })
  .strict();

export type AIChatContext = z.infer<typeof aiChatContextSchema>;

/**
 * Public event page context. Only the slug is trusted as a lookup key: the
 * server resolves the event and its public tournaments itself, so the client
 * (or the model) can never widen the scope to tournaments outside the event.
 */
export const aiEventContextSchema = z
  .object({
    contextType: z.literal("event"),
    eventSlug: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    eventName: z.string().trim().min(1).max(AI_CHAT_LIMITS.maxTournamentNameChars).optional(),
  })
  .strict();

export type AIEventChatContext = z.infer<typeof aiEventContextSchema>;
export type AIAnyChatContext = AIChatContext | AIEventChatContext;

export const isEventContext = (c: AIAnyChatContext | undefined): c is AIEventChatContext =>
  !!c && "contextType" in c && c.contextType === "event";

export const aiChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(AI_CHAT_LIMITS.maxMessageChars),
      }),
    )
    .min(1)
    .max(100)
    .refine((list) => list[list.length - 1]?.role === "user", {
      message: "The last message must come from the user.",
    }),
  context: z.union([aiEventContextSchema, aiChatContextSchema]).optional(),
});

export type AIChatRequest = z.infer<typeof aiChatRequestSchema>;
export type AIChatResponse = { reply: string; blocks?: AIResponseBlock[] } | { error: string };

export const AI_GENERIC_ERROR = "Something went wrong. Please try again.";
