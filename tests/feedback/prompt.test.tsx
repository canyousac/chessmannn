// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PublicFeedbackPrompt } from "@/components/feedback/PublicFeedbackPrompt";
import { defaultFeedbackFields } from "@/lib/feedback/fields";
import {
  getPublicFeedbackForm,
  getPublicFeedbackInvitation,
  submitFeedbackResponse,
} from "@/services/feedback/publicFeedback.functions";

vi.mock("@/services/feedback/publicFeedback.functions", () => ({
  getPublicFeedbackForm: vi.fn(),
  getPublicFeedbackInvitation: vi.fn(),
  submitFeedbackResponse: vi.fn(),
}));

const token = "a".repeat(32);
const form = {
  token,
  title: "Event feedback",
  description: null,
  thank_you_message: "Recorded",
  is_anonymous: true,
  fields: defaultFeedbackFields(),
};

afterEach(cleanup);
beforeEach(() => {
  window.localStorage.clear();
  vi.resetAllMocks();
  vi.mocked(getPublicFeedbackInvitation).mockResolvedValue({ available: true, token });
  vi.mocked(getPublicFeedbackForm).mockResolvedValue(form);
  vi.mocked(submitFeedbackResponse).mockResolvedValue({ ok: true });
});

function mount(kind: "event" | "tournament") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <PublicFeedbackPrompt kind={kind} slug="completed" />
    </QueryClientProvider>,
  );
  return client;
}

describe("automatic participant feedback", () => {
  it.each(["event", "tournament"] as const)(
    "opens available %s feedback without a click and submits",
    async (kind) => {
      mount(kind);
      await screen.findByRole("dialog");
      expect(getPublicFeedbackInvitation).toHaveBeenCalledWith({
        data: { kind, slug: "completed" },
      });
      fireEvent.click(screen.getByRole("radio", { name: "🙂" }));
      fireEvent.change(screen.getByLabelText("How can we improve?"), {
        target: { value: "More space" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Submit feedback" }));
      await screen.findByText("Recorded");
      expect(submitFeedbackResponse).toHaveBeenCalledWith({
        data: {
          token,
          answers: { rating: "🙂", improve: "More space" },
          clientToken: expect.any(String),
        },
      });
    },
  );

  it("does not open unavailable feedback or fetch its form", async () => {
    vi.mocked(getPublicFeedbackInvitation).mockResolvedValue({ available: false });
    const client = mount("event");
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(getPublicFeedbackForm).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the popup dismissed after invitation refresh", async () => {
    const client = mount("tournament");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
    await client.invalidateQueries({ queryKey: ["feedback-invitation"] });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("never offers the form again after this browser submitted it", async () => {
    mount("event");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("radio", { name: "🙂" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit feedback" }));
    await screen.findByText("Recorded");
    // The thank-you stays visible in the dialog that submitted.
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    // Simulate a refresh / new tab: a fresh mount in the same browser.
    cleanup();
    vi.mocked(getPublicFeedbackForm).mockClear();
    const client = mount("event");
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(getPublicFeedbackForm).not.toHaveBeenCalled();
  });
});
