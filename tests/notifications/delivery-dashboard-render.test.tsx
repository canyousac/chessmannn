// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { NotificationStats } from "@/services/notifications/notificationCenter.functions";

const stats: NotificationStats = {
  sentToday: 17,
  whatsappDelivered: 35,
  failed: 0,
  total: 80,
  readCount: 0,
  inAppTotal: 44,
  successRate: 100,
  days: 14,
  byDay: [{ day: "2026-08-24", total: 5, sent: 5, failed: 0 }],
  byChannel: [
    { channel: "in_app", total: 44, sent: 0, failed: 0 },
    { channel: "whatsapp", total: 36, sent: 35, failed: 1 },
  ],
  failureReasons: [],
} as NotificationStats;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  useServerFn: () => async () => stats,
}));

const { DeliveryDashboard } = await import("@/components/notifications/center/DeliveryDashboard");

function Wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("delivery dashboard", () => {
  it("renders real KPIs and treats in-app as untracked, not failed", async () => {
    render(<DeliveryDashboard />, { wrapper: Wrapper });

    expect(await screen.findByText("17")).toBeTruthy();
    expect(screen.getByText("35")).toBeTruthy();
    expect(screen.getByText("WhatsApp success rate")).toBeTruthy();
    expect(screen.getAllByText("97%").length).toBeGreaterThan(0);
    expect(screen.getByText(/In-app delivery is not tracked/i)).toBeTruthy();
    expect(screen.getByText(/Delivery tracking unavailable/i)).toBeTruthy();
    expect(screen.getAllByText("No delivery failures").length).toBeGreaterThan(0);
    expect(screen.getByText(/All tracked notifications were delivered successfully/i)).toBeTruthy();
    expect(screen.getByLabelText("Time window")).toBeTruthy();
  });
});
