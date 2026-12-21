// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";
import * as fav from "@/lib/design/tab-status-favicon";
import { TabStatusFavicon } from "@/components/common/TabStatusFavicon";
import { getTournamentDisplayStatus } from "@/lib/tournaments/display-status";
import { resolvePublicEventDisplayStatus } from "@/services/events/event-helpers";

const sel = `link[${fav.STATUS_FAVICON_ATTR}]`;
const current = () => document.head.querySelector(sel)?.getAttribute(fav.STATUS_FAVICON_ATTR);

beforeEach(() => {
  document.head.innerHTML = '<link rel="icon" href="/favicon.ico">';
  vi.spyOn(fav, "renderStatusFavicon").mockImplementation(async (s) => `data:image/png;${s}`);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const t = (o: Record<string, unknown>) =>
  getTournamentDisplayStatus({
    status: "published",
    is_public: true,
    num_rounds: 5,
    current_round: 0,
    ...o,
  } as never);

describe("browser tab status favicon", () => {
  it.each([
    ["running", t({ status: "running", current_round: 2 })],
    ["published", t({})],
    ["closed", t({ status: "completed", current_round: 5 })],
    ["offline", t({ status: "running", current_round: 2, is_public: false })],
    ["archived", t({ status: "archived" })],
  ])("tournament %s shows its indicator", async (expected, status) => {
    expect(status).toBe(expected);
    render(<TabStatusFavicon status={status} />);
    await waitFor(() => expect(current()).toBe(expected));
    // Static icon is kept in place but paused so Chromium can't prefer it.
    const ico = document.head.querySelector('link[href="/favicon.ico"]');
    expect(ico?.getAttribute("rel")).toBe("x-paused-icon");
    expect(document.head.querySelectorAll('link[rel~="icon"]').length).toBe(1);
  });

  it("dot specs: running green, published amber, offline hollow", () => {
    expect(fav.TAB_DOT_SPECS.running.hollow).toBe(false);
    expect(fav.TAB_DOT_SPECS.offline.hollow).toBe(true);
    expect(fav.TAB_DOT_SPECS.published.color).not.toBe(fav.TAB_DOT_SPECS.running.color);
  });

  it("event running follows a running section", async () => {
    const s = resolvePublicEventDisplayStatus("published", [
      { status: "running", num_rounds: 5, current_round: 2 },
    ]);
    render(<TabStatusFavicon status={s} />);
    await waitFor(() => expect(current()).toBe("running"));
  });

  it("unrelated pages keep the normal favicon", () => {
    render(<TabStatusFavicon status={null} />);
    expect(current()).toBeUndefined();
  });

  it("navigation updates, and leaving restores the normal favicon", async () => {
    const { rerender, unmount } = render(<TabStatusFavicon status="running" />);
    await waitFor(() => expect(current()).toBe("running"));
    rerender(<TabStatusFavicon status="archived" />);
    await waitFor(() => expect(current()).toBe("archived"));
    expect(document.head.querySelectorAll(sel).length).toBe(1);
    unmount();
    expect(current()).toBeUndefined();
    expect(document.head.querySelector('link[href="/favicon.ico"]')?.getAttribute("rel")).toBe(
      "icon",
    );
  });
});
