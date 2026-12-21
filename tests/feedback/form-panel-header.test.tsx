// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FeedbackFormPanel } from "@/components/feedback/FeedbackFormPanel";

// The tab bar measures itself with a ResizeObserver, which jsdom lacks.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;

const { bundle } = vi.hoisted(() => ({
  bundle: {
    form: {
      id: "form-1",
      organization_id: "org-1",
      event_id: null,
      tournament_id: "tournament-1",
      title: "Share your feedback",
      description: null,
      thank_you_message: null,
      is_anonymous: false,
      status: "published",
      public_token: "token-1",
      created_by: null,
      created_at: "2026-10-22T04:00:00Z",
      updated_at: "2026-10-22T04:00:00Z",
    },
    fields: [
      {
        id: "field-1",
        form_id: "form-1",
        field_key: "rating",
        label: "How would you rate us?",
        help_text: null,
        field_type: "single_choice",
        is_required: true,
        position: 0,
        config: { display: "emoji", options: ["😡", "🙁", "😐", "🙂", "😍"] },
        created_at: "2026-10-22T04:00:00Z",
        updated_at: "2026-10-22T04:00:00Z",
      },
    ],
    displayOptions: {},
  },
}));

// The panel reads the form through a server function; the test supplies the
// already-loaded bundle so the header renders without a network round-trip.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: bundle, isPending: false, isError: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock("@/services/feedback/feedbackForms.functions", () => ({
  getFeedbackForm: vi.fn(),
  saveFeedbackForm: vi.fn(),
  closeFeedbackForm: vi.fn(),
  reopenFeedbackForm: vi.fn(),
  deleteFeedbackForm: vi.fn(),
  listFeedbackResponses: vi.fn(),
}));

afterEach(cleanup);

function openPanel() {
  // Radix layers call these pointer helpers, which jsdom does not implement.
  Element.prototype.hasPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  return render(
    <FeedbackFormPanel
      target={{ tournament_id: "tournament-1" }}
      slug="hundai"
      eligibility={{ tournamentStatus: "published" }}
    />,
  );
}

const headerOf = () =>
  (screen.getByRole("heading", { name: "Feedback form" }).closest("section") as HTMLElement)
    .firstElementChild as HTMLElement;

describe("feedback form header", () => {
  it("collapses the guidance into the info marker instead of a header paragraph", () => {
    openPanel();
    expect(screen.queryByText(/Collect participant feedback/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "About the feedback form" }));
    expect(screen.queryByText(/Changes apply as soon as you save/i)).not.toBeNull();
  });

  it("keeps the share control in the header row beside the title", () => {
    openPanel();
    const header = headerOf();
    expect(header.contains(screen.getByRole("button", { name: "Share" }))).toBe(true);
    expect(header.contains(screen.getByRole("button", { name: "About the feedback form" }))).toBe(
      true,
    );
  });

  it("leaves open and closed to the share control, with no header toggle", () => {
    openPanel();
    const header = headerOf();
    expect(header.querySelector('[role="switch"]')).toBeNull();
    expect(header.textContent).not.toContain("Accepting responses");
  });
});
