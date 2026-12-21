import { describe, expect, it } from "vitest";

import {
  axisTickInterval,
  inAppReadRate,
  toChannelRows,
  toVolumePoints,
  untrackedChannels,
  volumeSummary,
  whatsappSuccessRate,
} from "@/components/notifications/center/deliveryDashboard.presenter";
import type { NotificationStats } from "@/services/notifications/notificationCenter.functions";

const byChannel = [
  { channel: "in_app", total: 44, sent: 0, failed: 0 },
  { channel: "whatsapp", total: 36, sent: 35, failed: 1 },
] as NotificationStats["byChannel"];

describe("delivery dashboard presenter", () => {
  it("marks in-app as untracked instead of 44 failures", () => {
    const rows = toChannelRows(byChannel);
    const inApp = rows.find((row) => row.channel === "in_app")!;
    expect(inApp.tracked).toBe(false);
    expect(inApp.failed).toBe(0);
    expect(inApp.successRate).toBeNull();
    expect(untrackedChannels(rows).map((row) => row.channel)).toEqual(["in_app"]);
  });

  it("keeps a channel tracked once it reports real deliveries or failures", () => {
    const rows = toChannelRows([
      { channel: "in_app", total: 10, sent: 4, failed: 1 },
    ] as NotificationStats["byChannel"]);
    expect(rows[0]!.tracked).toBe(true);
    expect(rows[0]!.successRate).toBe(40);
  });

  it("derives the WhatsApp success rate from the WhatsApp channel row only", () => {
    expect(whatsappSuccessRate(toChannelRows(byChannel))).toBe(97);
    expect(whatsappSuccessRate(toChannelRows([]))).toBeNull();
  });

  it("orders tracked channels before untracked ones", () => {
    expect(toChannelRows(byChannel).map((row) => row.channel)).toEqual(["whatsapp", "in_app"]);
  });

  it("computes the in-app read rate from the existing counters", () => {
    expect(inAppReadRate({ readCount: 11, inAppTotal: 44 } as NotificationStats)).toBe(25);
    expect(inAppReadRate({ readCount: 0, inAppTotal: 0 } as NotificationStats)).toBe(0);
  });

  it("maps by-day rows to labelled chart points", () => {
    const points = toVolumePoints([
      { day: "2026-08-24", total: 5, sent: 4, failed: 1 },
    ] as NotificationStats["byDay"]);
    expect(points).toHaveLength(1);
    expect(points[0]!.total).toBe(5);
    expect(points[0]!.failed).toBe(1);
    expect(points[0]!.label).not.toBe("");
  });

  it("thins axis ticks on longer windows", () => {
    expect(axisTickInterval(7)).toBe(0);
    expect(axisTickInterval(14)).toBe(1);
    expect(axisTickInterval(30)).toBe(3);
    expect(axisTickInterval(90)).toBe(6);
  });

  it("summarises the chart for screen readers", () => {
    const points = toVolumePoints([
      { day: "2026-08-23", total: 2, sent: 2, failed: 0 },
      { day: "2026-08-24", total: 5, sent: 4, failed: 1 },
    ] as NotificationStats["byDay"]);
    const summary = volumeSummary(points, 14);
    expect(summary).toContain("7 notifications");
    expect(summary).toContain("1 failed");
    expect(volumeSummary([], 14)).toContain("No notifications");
  });
});
