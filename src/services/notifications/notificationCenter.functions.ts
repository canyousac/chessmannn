// Phase 5.7 — Notification Center read/write surface.
//
// Everything reads the existing Phase 5.3 outbox through two SECURITY DEFINER
// aggregates; the only write path is a resend, which republishes through the
// ordinary notification service so the outbox records the attempt exactly like
// any other publish. No channel, template or dispatcher code is touched.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { publishNotificationSafely, registrantRecipient } from "@/lib/notifications/publishers";
import { isNotificationChannelId, type NotificationChannelId } from "@/lib/notifications/types";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";

import {
  feedQuerySchema,
  resendSchema,
  settingsSchema,
  statsQuerySchema,
  threadQuerySchema,
  type NotificationFeedQuery,
} from "./notificationCenter.schema";

/** Events an organizer may resend by hand. */
export const RESENDABLE_EVENTS = [
  "registration.submitted",
  "registration.confirmed",
  "payment.approved",
  "payment.rejected",
] as const;

export type ResendableEvent = (typeof RESENDABLE_EVENTS)[number];

export function isResendableEvent(name: string): name is ResendableEvent {
  return (RESENDABLE_EVENTS as readonly string[]).includes(name);
}

export interface NotificationFeedItem {
  deliveryId: string;
  /** Event of the LATEST attempt in this delivery thread. Resend targets it. */
  eventId: string;
  /** Head of the resend chain — stable identity of the notification. */
  rootEventId: string;
  eventName: string;
  recipient: string;
  channel: string;
  status: string;
  priority: string;
  attemptCount: number;
  /** Delivery rows recorded for this thread (dispatches + resends). */
  attemptTotal: number;
  /** Earlier attempts superseded by the one shown. */
  supersededCount: number;
  /** When the notification was first attempted. */
  firstCreatedAt: string | null;
  lastAttemptAt: string | null;
  errorMessage: string | null;
  providerMessageId: string | null;
  createdAt: string;
  occurredAt: string | null;
  playerName: string | null;
  registrationNumber: string | null;
  tournamentName: string | null;
  phone: string | null;
  readCount: number | null;
  totalCount: number | null;
  resendable: boolean;
}

export interface NotificationFeed {
  items: NotificationFeedItem[];
  total: number;
  limit: number;
  offset: number;
}

interface RawFeedRow {
  delivery_id: string;
  event_id: string;
  root_event_id?: string | null;
  event_name: string;
  recipient: string;
  channel: string;
  status: string;
  priority: string | null;
  attempt_count: number | null;
  attempt_total?: number | null;
  superseded_count?: number | null;
  first_created_at?: string | null;
  last_attempt_at: string | null;
  error_message: string | null;
  provider_message_id: string | null;
  created_at: string;
  occurred_at: string | null;
  payload: Record<string, unknown> | null;
  read_count: number | null;
  total_count: number | null;
}

function text(payload: Record<string, unknown> | null, key: string): string | null {
  const value = payload?.[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function toItem(row: RawFeedRow): NotificationFeedItem {
  return {
    deliveryId: row.delivery_id,
    eventId: row.event_id,
    rootEventId: row.root_event_id ?? row.event_id,
    eventName: row.event_name,
    recipient: row.recipient,
    channel: row.channel,
    status: row.status,
    priority: row.priority ?? "normal",
    attemptCount: row.attempt_count ?? 0,
    attemptTotal: row.attempt_total ?? 1,
    supersededCount: row.superseded_count ?? 0,
    firstCreatedAt: row.first_created_at ?? row.created_at,
    lastAttemptAt: row.last_attempt_at,
    errorMessage: row.error_message,
    providerMessageId: row.provider_message_id,
    createdAt: row.created_at,
    occurredAt: row.occurred_at,
    playerName: text(row.payload, "player_name") ?? text(row.payload, "full_name"),
    registrationNumber: text(row.payload, "registration_number"),
    tournamentName: text(row.payload, "tournament_name"),
    phone: text(row.payload, "phone"),
    readCount: row.read_count,
    totalCount: row.total_count,
    resendable: isResendableEvent(row.event_name),
  };
}

export const listNotificationHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => feedQuerySchema.parse(data ?? {}))
  .handler(async ({ data, context }): Promise<NotificationFeed> => {
    const query = data as NotificationFeedQuery;
    const org = await getCurrentOrganization(context);
    const { data: result, error } = await context.supabase.rpc("notification_center_feed", {
      _organization_id: org.id,
      _channel: query.channel,
      _status: query.status,
      _read: query.read,
      _search: query.search,
      _limit: query.limit,
      _offset: query.offset,
    });
    if (error) throw new Error(error.message);
    const payload = (result ?? {}) as {
      items?: RawFeedRow[];
      total?: number;
      limit?: number;
      offset?: number;
    };
    return {
      items: (payload.items ?? []).map(toItem),
      total: Number(payload.total ?? 0),
      limit: Number(payload.limit ?? query.limit),
      offset: Number(payload.offset ?? query.offset),
    };
  });

export interface NotificationStats {
  sentToday: number;
  whatsappDelivered: number;
  failed: number;
  total: number;
  readCount: number;
  inAppTotal: number;
  successRate: number;
  days: number;
  byDay: { day: string; total: number; sent: number; failed: number }[];
  byChannel: { channel: string; total: number; sent: number; failed: number }[];
  failureReasons: { reason: string; total: number }[];
}

export const getNotificationStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => statsQuerySchema.parse(data ?? {}))
  .handler(async ({ data, context }): Promise<NotificationStats> => {
    const org = await getCurrentOrganization(context);
    const { data: result, error } = await context.supabase.rpc("notification_center_stats", {
      _organization_id: org.id,
      _days: data.days,
    });
    if (error) throw new Error(error.message);
    const raw = (result ?? {}) as Record<string, unknown>;
    const num = (key: string) => Number(raw[key] ?? 0);
    const total = num("total");
    const failed = num("failed");
    return {
      sentToday: num("sent_today"),
      whatsappDelivered: num("whatsapp_delivered"),
      failed,
      total,
      readCount: num("read_count"),
      inAppTotal: num("in_app_total"),
      successRate: total > 0 ? Math.round(((total - failed) / total) * 100) : 0,
      days: num("days"),
      byDay: (raw["by_day"] ?? []) as NotificationStats["byDay"],
      byChannel: (raw["by_channel"] ?? []) as NotificationStats["byChannel"],
      failureReasons: (raw["failure_reasons"] ?? []) as NotificationStats["failureReasons"],
    };
  });

/**
 * Every attempt recorded for one delivery thread (root event x recipient x
 * channel), newest first. The feed shows the latest attempt only; this exposes
 * the superseded ones behind the Timeline dialog.
 */
export interface NotificationAttempt {
  deliveryId: string;
  eventId: string;
  rootEventId: string;
  recipient: string;
  channel: string;
  status: string;
  attemptCount: number;
  attemptNumber: number;
  attemptTotal: number;
  isLatest: boolean;
  superseded: boolean;
  isResend: boolean;
  createdAt: string;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  errorMessage: string | null;
  providerMessageId: string | null;
}

interface RawAttemptRow {
  delivery_id: string;
  event_id: string;
  root_event_id: string;
  recipient: string;
  channel: string;
  status: string;
  attempt_count: number | null;
  attempt_number: number | null;
  attempt_total: number | null;
  is_latest: boolean;
  superseded: boolean;
  is_resend: boolean;
  created_at: string;
  last_attempt_at: string | null;
  next_retry_at: string | null;
  error_message: string | null;
  provider_message_id: string | null;
}

export const getNotificationThread = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => threadQuerySchema.parse(data ?? {}))
  .handler(async ({ data, context }): Promise<NotificationAttempt[]> => {
    const org = await getCurrentOrganization(context);
    const { data: result, error } = await context.supabase.rpc("notification_center_thread", {
      _organization_id: org.id,
      _root_event_id: data.rootEventId,
      _recipient: data.recipient,
      _channel: data.channel,
    });
    if (error) throw new Error(error.message);
    const rows = ((result ?? {}) as { attempts?: RawAttemptRow[] }).attempts ?? [];
    return rows.map((row) => ({
      deliveryId: row.delivery_id,
      eventId: row.event_id,
      rootEventId: row.root_event_id,
      recipient: row.recipient,
      channel: row.channel,
      status: row.status,
      attemptCount: row.attempt_count ?? 0,
      attemptNumber: row.attempt_number ?? 1,
      attemptTotal: row.attempt_total ?? rows.length,
      isLatest: Boolean(row.is_latest),
      superseded: Boolean(row.superseded),
      isResend: Boolean(row.is_resend),
      createdAt: row.created_at,
      lastAttemptAt: row.last_attempt_at,
      nextRetryAt: row.next_retry_at,
      errorMessage: row.error_message,
      providerMessageId: row.provider_message_id,
    }));
  });

export interface NotificationSettings {
  organizationId: string;
  whatsappEnabled: boolean;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  defaultChannels: NotificationChannelId[];
  updatedAt: string | null;
}

interface SettingsRow {
  organization_id: string;
  whatsapp_enabled: boolean;
  in_app_enabled: boolean;
  email_enabled: boolean;
  default_channels: string[] | null;
  updated_at: string | null;
}

function toSettings(organizationId: string, row: SettingsRow | null): NotificationSettings {
  return {
    organizationId,
    whatsappEnabled: row?.whatsapp_enabled ?? true,
    inAppEnabled: row?.in_app_enabled ?? true,
    emailEnabled: row?.email_enabled ?? false,
    defaultChannels: (row?.default_channels ?? ["in_app", "whatsapp"]).filter(
      isNotificationChannelId,
    ),
    updatedAt: row?.updated_at ?? null,
  };
}

export const getNotificationSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<NotificationSettings> => {
    const org = await getCurrentOrganization(context);
    const { data, error } = await context.supabase
      .from("notification_settings")
      .select(
        "organization_id, whatsapp_enabled, in_app_enabled, email_enabled, default_channels, updated_at",
      )
      .eq("organization_id", org.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return toSettings(org.id, data as SettingsRow | null);
  });

export const saveNotificationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => settingsSchema.parse(data))
  .handler(async ({ data, context }): Promise<NotificationSettings> => {
    const org = await getCurrentOrganization(context);
    const defaults: string[] = [];
    if (data.inAppEnabled) defaults.push("in_app");
    if (data.whatsappEnabled) defaults.push("whatsapp");
    if (data.emailEnabled) defaults.push("email");

    const { data: row, error } = await context.supabase
      .from("notification_settings")
      .upsert(
        {
          organization_id: org.id,
          whatsapp_enabled: data.whatsappEnabled,
          in_app_enabled: data.inAppEnabled,
          email_enabled: data.emailEnabled,
          default_channels: defaults,
        },
        { onConflict: "organization_id" },
      )
      .select(
        "organization_id, whatsapp_enabled, in_app_enabled, email_enabled, default_channels, updated_at",
      )
      .maybeSingle();
    if (error) throw new Error(error.message);
    return toSettings(org.id, row as SettingsRow | null);
  });

export interface ResendResult {
  eventId: string;
  published: boolean;
  channels: string[];
  message: string;
}

/**
 * Resends one notification event. The original event row is the source of
 * truth: the same name, scope and payload are republished under a fresh
 * idempotency key so the outbox records the resend as its own attempt.
 */
export const resendNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => resendSchema.parse(data))
  .handler(async ({ data, context }): Promise<ResendResult> => {
    const org = await getCurrentOrganization(context);
    const { data: row, error } = await context.supabase
      .from("notification_events")
      .select("event_id, event_name, organization_id, tournament_id, payload, priority, channels")
      .eq("event_id", data.eventId)
      .eq("organization_id", org.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("That notification no longer exists.");

    const event = row as unknown as {
      event_id: string;
      event_name: string;
      organization_id: string;
      tournament_id: string | null;
      payload: Record<string, unknown> | null;
      priority: string | null;
      channels: string[] | null;
    };

    if (!isResendableEvent(event.event_name)) {
      throw new Error("This notification type cannot be resent.");
    }

    const payload = { ...(event.payload ?? {}) };
    const registrationId = text(payload, "registration_id");
    let phone = text(payload, "phone");
    let email = text(payload, "email");
    const fullName = text(payload, "player_name") ?? text(payload, "full_name");

    if (registrationId && (!phone || !email)) {
      const { data: reg } = await context.supabase
        .from("registrations")
        .select("phone, email")
        .eq("id", registrationId)
        .maybeSingle();
      const contact = reg as { phone: string | null; email: string | null } | null;
      phone = phone ?? contact?.phone ?? null;
      email = email ?? contact?.email ?? null;
    }

    const channels = (event.channels ?? []).filter(isNotificationChannelId);
    const needsPhone =
      channels.length === 0 || channels.some((c) => c === "whatsapp" || c === "sms");
    if (needsPhone && !phone && !channels.includes("in_app")) {
      throw new Error("This recipient has no phone number on file.");
    }

    if (phone) payload["phone"] = phone;
    if (email) payload["email"] = email;
    // Keep the whole resend chain on ONE thread: a resend of a resend still
    // points at the original event, so the feed collapses every attempt into
    // the same notification instead of spawning a new "failed" history row.
    const rootEventId = text(payload, "resent_from_event_id") ?? event.event_id;
    payload["resent_from_event_id"] = rootEventId;

    const result = await publishNotificationSafely({
      name: event.event_name,
      scope: event.tournament_id
        ? { organizationId: event.organization_id, tournamentId: event.tournament_id }
        : { organizationId: event.organization_id },
      recipients: [
        registrantRecipient({
          registrationId: registrationId ?? event.event_id,
          fullName,
          email,
          phone,
        }),
      ],
      idempotencyKey: `resend:${rootEventId}:${new Date().toISOString()}`,
      payload,
      ...(channels.length > 0 ? { channels } : {}),
    });

    // "Published" must reflect what the provider actually accepted, not merely
    // that the notification layer did not throw.
    const delivered = (result?.deliveries ?? []).some((d) => d.status === "sent");
    const attempted = (result?.deliveries ?? []).length > 0;
    const published = result !== null && delivered;

    return {
      eventId: result?.eventId || event.event_id,
      published,
      channels,
      message: published
        ? "Notification resent."
        : attempted
          ? "The provider rejected the resend. Check the delivery log."
          : "The notification could not be resent. Check the delivery log.",
    };
  });
