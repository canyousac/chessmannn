// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  push: vi.fn(),
  list: vi.fn(),
  campaigns: vi.fn(),
  saveCampaign: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/services/ads/ads.functions", () => ({
  listAdminAds: mocks.list,
  saveAd: mocks.save,
  setAdActive: mocks.push,
  deleteAd: vi.fn(),
  listApprovedAdDomains: vi.fn().mockResolvedValue(["uber.com", "ubereats.com"]),
  addApprovedAdDomain: vi.fn(),
  removeApprovedAdDomain: vi.fn(),
}));
vi.mock("@/services/ads/campaigns.functions", () => ({
  listAdminCampaigns: mocks.campaigns,
  saveCampaign: mocks.saveCampaign,
  pushCampaign: vi.fn(),
  stopCampaign: vi.fn(),
  archiveCampaign: vi.fn(),
  getLiveCampaigns: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { channel: () => ({ send: () => Promise.resolve() }) },
}));
vi.mock("@/components/common/ConfirmDialog", () => ({
  ConfirmDialog: (p: { open: boolean; title: string; onConfirm: () => void }) =>
    p.open ? (
      <div role="alertdialog">
        <h2>{p.title}</h2>
        <button onClick={p.onConfirm}>Confirm</button>
      </div>
    ) : null,
}));
import { Route } from "@/routes/_authenticated/admin.ads";
const Page = Route.options.component as React.ComponentType;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  window.matchMedia = vi.fn().mockReturnValue({ matches: false });
  mocks.list.mockResolvedValue([
    {
      id: "card-1",
      name: "Uber card",
      advertiser: "Uber",
      image_url: "https://example.com/image.jpg",
      headline: "Ride home",
      cta_label: "Learn more",
      destination_url: "https://uber.com/",
      slots: ["PUBLIC_PLAYER_TOP"],
      is_active: false,
      starts_at: null,
      ends_at: null,
    },
  ]);
  mocks.campaigns.mockResolvedValue([]);
  mocks.save.mockResolvedValue({ ok: true });
  mocks.saveCampaign.mockResolvedValue({ ok: true });
  mocks.push.mockResolvedValue({ ok: true });
});
afterEach(cleanup);
function mount() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );
}

describe("Ads administration reference", () => {
  it("opens existing cards in a drawer, previews edits and saves the existing payload", async () => {
    mount();
    await screen.findByText("Uber card");
    expect(screen.queryByLabelText("Internal name")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const drawer = screen.getByRole("dialog");
    expect(within(drawer).getByLabelText("Internal name").getAttribute("value")).toBe("Uber card");
    fireEvent.change(within(drawer).getByLabelText("Headline (optional)"), {
      target: { value: "Updated creative" },
    });
    expect(within(drawer).getByText("Updated creative")).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: "card-1",
          headline: "Updated creative",
          slots: ["PUBLIC_PLAYER_TOP"],
        }),
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks before discarding changed card fields", async () => {
    mount();
    await screen.findByText("Uber card");
    fireEvent.click(screen.getByRole("button", { name: "New card" }));
    fireEvent.change(screen.getByLabelText("Internal name"), { target: { value: "Unsaved" } });
    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
    expect(screen.getByRole("alertdialog", { hidden: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm", hidden: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("switches to campaigns and saves a draft through the pinned footer", async () => {
    mount();
    await screen.findByText("Uber card");
    fireEvent.click(screen.getByRole("tab", { name: /Full-page campaigns/ }));
    expect(screen.queryByText("Uber card")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "New campaign" })[0]);
    fireEvent.change(screen.getByLabelText("Internal name"), {
      target: { value: "Campaign draft" },
    });
    fireEvent.change(screen.getByLabelText("Headline"), { target: { value: "Campaign headline" } });
    fireEvent.change(screen.getByLabelText("Image"), {
      target: { value: "https://example.com/image.jpg" },
    });
    expect(screen.getByRole("button", { name: "Save & schedule" }).hasAttribute("disabled")).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() =>
      expect(mocks.saveCampaign).toHaveBeenCalledWith({
        data: expect.objectContaining({ name: "Campaign draft", mode: "draft", starts_at: null }),
      }),
    );
  });

  it("pushes the saved card only after confirmation", async () => {
    mount();
    await screen.findByText("Uber card");
    fireEvent.click(screen.getByRole("button", { name: "Push now" }));
    expect(mocks.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm", hidden: true }));
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith({ data: { id: "card-1", active: true } }),
    );
  });
});
