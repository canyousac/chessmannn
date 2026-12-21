// Notification Center redesign — pure presentation logic for the Dashboard tab.
//
// Every value here is derived from the existing `notification_center_stats`
// RPC payload (see getNotificationStats). Nothing is invented: the helpers only
// reshape the counts the backend already returns so the UI can distinguish a
// tracked delivery failure from a channel that has no delivery telemetry.

import type { NotificationStats } from "@/services/notifications/notificationCenter.functions";

import { CHANNEL_LABELS } from "./presentation";

/** Channels whose outbox rows never reach a `sent`/`failed` delivery state. */
export const UNTRACKED_CHANNELS = new Set(["in_app"]);

export interface ChannelRow {
  channel: string;
  label: string;
  total: number;
  sent: number;
  failed: number;
  /** Delivery telemetry exists for this channel (sent/failed are meaningful). */
  tracked: boolean;
  /** Delivery rate in percent, or null when the channel is untracked. */
  successRate: number | null;
}

function rate(sent: number, total: number): number {
  return total > 0 ? Math.round((sent / total) * 100) : 0;
}

/**
 * Normalises `by_channel` rows. A channel counts as untracked when it is a
 * known telemetry-free channel AND the backend recorded neither a delivery nor
 * a failure for it — that is the "0/44" case, which must never be rendered as
 * 44 failures.
 */
export function toChannelRows(byChannel: NotificationStats["byChannel"]): ChannelRow[] {
  return byChannel
    .map((entry) => {
      const total = Number(entry.total);
      const sent = Number(entry.sent);
      const failed = Number(entry.failed);
      const tracked = !(UNTRACKED_CHANNELS.has(entry.channel) && sent === 0 && failed === 0);
      return {
        channel: entry.channel,
        label: CHANNEL_LABELS[entry.channel] ?? entry.channel,
        total,
        sent,
        failed,
        tracked,
        successRate: tracked ? rate(sent, total) : null,
      };
    })
    .sort((a, b) => {
      if (a.tracked !== b.tracked) return a.tracked ? -1 : 1;
      return b.total - a.total;
    });
}

/**
 * WhatsApp delivery rate, derived from the WhatsApp row of `by_channel`.
 * Returns null when WhatsApp sent nothing in the window, so the UI can show
 * "—" instead of a misleading 0%.
 */
export function whatsappSuccessRate(rows: ChannelRow[]): number | null {
  const row = rows.find((entry) => entry.channel === "whatsapp");
  if (!row || row.total === 0) return null;
  return rate(row.sent, row.total);
}

/** The untracked channels present in the window, used for the advisory banner. */
export function untrackedChannels(rows: ChannelRow[]): ChannelRow[] {
  return rows.filter((row) => !row.tracked && row.total > 0);
}

/** In-app read rate over the window (app_notifications read_at / total). */
export function inAppReadRate(stats: NotificationStats): number {
  return rate(stats.readCount, stats.inAppTotal);
}

export interface VolumePoint {
  day: string;
  label: string;
  total: number;
  sent: number;
  failed: number;
}

const DAY_LABEL = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

export function toVolumePoints(byDay: NotificationStats["byDay"]): VolumePoint[] {
  return byDay.map((entry) => {
    const parsed = new Date(`${entry.day}T00:00:00`);
    return {
      day: entry.day,
      label: Number.isNaN(parsed.getTime()) ? entry.day : DAY_LABEL.format(parsed),
      total: Number(entry.total),
      sent: Number(entry.sent),
      failed: Number(entry.failed),
    };
  });
}

/** Keeps x-axis labels from colliding on long windows (0 = show every tick). */
export function axisTickInterval(pointCount: number): number {
  if (pointCount <= 10) return 0;
  if (pointCount <= 20) return 1;
  if (pointCount <= 45) return 3;
  return 6;
}

/** Accessible one-line summary of the chart for screen readers. */
export function volumeSummary(points: VolumePoint[], windowDays: number): string {
  if (points.length === 0) return `No notifications recorded in the last ${windowDays} days.`;
  const total = points.reduce((sum, point) => sum + point.total, 0);
  const failed = points.reduce((sum, point) => sum + point.failed, 0);
  const busiest = points.reduce((best, point) => (point.total > best.total ? point : best));
  return `${total} notifications over ${points.length} active days in the last ${windowDays} days, ${failed} failed. Busiest day ${busiest.label} with ${busiest.total}.`;
}
