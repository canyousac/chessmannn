// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicCampaign } from "@/lib/ads/campaigns";

// --- fakes -------------------------------------------------------------------
type Handler = () => void;
const channels: { name: string; handlers: Handler[]; status?: (s: string) => void }[] = [];
const removed: string[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: (name: string) => {
      const ch = {
        name,
        handlers: [] as Handler[],
        status: undefined as undefined | ((s: string) => void),
      };
      channels.push(ch);
      const api = {
        on: (_t: string, _f: unknown, h: Handler) => {
          ch.handlers.push(h);
          return api;
        },
        subscribe: (s?: (state: string) => void) => {
          ch.status = s;
          return api;
        },
      };
      return api;
    },
    removeChannel: async (c: unknown) => {
      removed.push(String((c as object) && "x"));
    },
  },
}));

let serverState: { campaigns: PublicCampaign[]; nextBoundary: string | null } = {
  campaigns: [],
  nextBoundary: null,
};
let fetches = 0;
vi.mock("@/services/ads/campaigns.functions", () => ({ getLiveCampaigns: {} }));
vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => async () => {
    fetches++;
    return structuredClone(serverState);
  },
}));

const { PublicFullPageCampaign } = await import("@/components/ads/FullPageCampaign");
const { __resetMemorySeen } = await import("@/lib/ads/campaigns");

const camp = (id: string, p: Partial<PublicCampaign> = {}): PublicCampaign => ({
  id,
  image_url: "https://cdn.example.com/a.jpg",
  headline: `Headline ${id}`,
  body: null,
  cta_label: "Visit",
  destination_url: "https://chessmanager.in",
  starts_at: null,
  ends_at: null,
  pushed_at: "2026-10-12T10:00:00Z",
  activation: "pushed",
  ...p,
});

const signal = async () => {
  await act(async () => {
    for (const ch of channels) for (const h of ch.handlers) h();
    await vi.advanceTimersByTimeAsync(400);
  });
};
const tick = async (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

function mount() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <PublicFullPageCampaign />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  vi.setSystemTime(new Date("2026-10-12T10:00:00Z"));
  localStorage.clear();
  __resetMemorySeen();
  channels.length = 0;
  removed.length = 0;
  fetches = 0;
  serverState = { campaigns: [], nextBoundary: null };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("live delivery without refresh", () => {
  it("a push appears on an already-open page via a Realtime signal", async () => {
    mount();
    await tick(10);
    expect(screen.queryByRole("dialog")).toBeNull();
    serverState = { campaigns: [camp("a")], nextBoundary: null };
    await signal();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Headline a")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Visit" }).getAttribute("href")).toBe(
      "https://chessmanager.in",
    );
  });

  it("a scheduled campaign appears at its start time with no signal", async () => {
    serverState = { campaigns: [], nextBoundary: "2026-10-12T10:05:00Z" };
    mount();
    await tick(10);
    serverState = {
      campaigns: [camp("s", { activation: "scheduled", starts_at: "2026-10-12T10:05:00Z" })],
      nextBoundary: null,
    };
    await tick(5 * 60_000 + 1500);
    expect(screen.getByText("Headline s")).toBeTruthy();
  });

  it("stopping closes the open overlay", async () => {
    serverState = { campaigns: [camp("a")], nextBoundary: null };
    mount();
    await tick(10);
    expect(screen.getByRole("dialog")).toBeTruthy();
    serverState = { campaigns: [], nextBoundary: null };
    await signal();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("duplicate signals produce one overlay and one fetch", async () => {
    mount();
    await tick(10);
    const before = fetches;
    serverState = { campaigns: [camp("a")], nextBoundary: null };
    await act(async () => {
      for (let i = 0; i < 5; i++) for (const ch of channels) for (const h of ch.handlers) h();
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetches - before).toBe(1);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("reconnect and the 60s reconciliation recover a missed signal", async () => {
    mount();
    await tick(10);
    serverState = { campaigns: [camp("a")], nextBoundary: null };
    await tick(61_000); // signal missed; poll recovers
    expect(screen.getByText("Headline a")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close sponsored campaign" }));
    serverState = {
      campaigns: [camp("a"), camp("b", { pushed_at: "2026-10-12T10:01:00Z" })],
      nextBoundary: null,
    };
    await act(async () => {
      for (const ch of channels) ch.status?.("SUBSCRIBED");
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(screen.getByText("Headline b")).toBeTruthy();
  });

  it("a dismissed campaign never reappears (signals, tab return, remount)", async () => {
    serverState = { campaigns: [camp("a")], nextBoundary: null };
    const view = mount();
    await tick(10);
    fireEvent.click(screen.getByRole("button", { name: "Close sponsored campaign" }));
    await signal();
    document.dispatchEvent(new Event("visibilitychange"));
    await tick(400);
    expect(screen.queryByRole("dialog")).toBeNull();
    view.unmount();
    mount();
    await tick(10);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("subscribes on mount and cleans up on unmount", async () => {
    const view = mount();
    await tick(10);
    expect(channels.length).toBe(2);
    view.unmount();
    expect(removed.length).toBe(2);
  });
});

describe("management pages", () => {
  it("only public event and tournament routes mount the live overlay", async () => {
    const { execSync } = await import("node:child_process");
    const hits = execSync("grep -rl 'PublicFullPageCampaign' src/routes || true").toString().trim();
    expect(hits.split("\n").sort()).toEqual([
      "src/routes/event.$slug.tsx",
      "src/routes/t.$slug.index.tsx",
    ]);
    expect(
      execSync("grep -rl 'PublicFullPageCampaign' src/routes/_authenticated || true")
        .toString()
        .trim(),
    ).toBe("");
  });
});
