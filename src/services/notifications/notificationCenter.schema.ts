// Phase 5.7 — Notification Center input schemas.

import { z } from "zod";

export const feedQuerySchema = z.object({
  channel: z.enum(["all", "in_app", "whatsapp", "email", "sms", "push"]).default("all"),
  status: z.enum(["all", "sent", "failed", "pending", "skipped"]).default("all"),
  read: z.enum(["all", "read", "unread"]).default("all"),
  search: z.string().trim().max(120).nullable().default(null),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
});

export type NotificationFeedQuery = z.infer<typeof feedQuerySchema>;

export const statsQuerySchema = z.object({
  days: z.number().int().min(1).max(90).default(14),
});

export const settingsSchema = z.object({
  whatsappEnabled: z.boolean(),
  inAppEnabled: z.boolean(),
  emailEnabled: z.boolean(),
});

export const resendSchema = z.object({
  eventId: z.string().uuid(),
});

export const threadQuerySchema = z.object({
  rootEventId: z.string().uuid(),
  recipient: z.string().min(1),
  channel: z.string().min(1),
});
