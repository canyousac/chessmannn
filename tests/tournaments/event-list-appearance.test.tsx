// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventGroup } from "@/components/tournaments/TournamentsBrowser";
import type { EventSummary } from "@/services/events/events.types";

const event = {
  id: "event-one",
  name: "Autumn Open",
  status: "published",
  start_date: "2026-11-02",
  venue: "Chess Hall",
} as EventSummary;
beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("event list appearance controls", () => {
  it("keeps event-only colours separate from tournament preferences across remounts", async () => {
    localStorage.setItem("tp-colors", JSON.stringify({ "event-one": "#ef4444" }));
    const props = {
      event,
      tournaments: [],
      onOpenEvent: vi.fn(),
      onOpenTournament: vi.fn(),
      onArchiveEvent: vi.fn(),
    };
    const view = render(<EventGroup {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Event options for Autumn Open" }));
    fireEvent.click(screen.getByRole("button", { name: "Theme color #16a34a" }));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem("tp-event-colors") || "{}")[event.id]).toBe("#16a34a"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Artwork color #ef4444" }));
    expect(JSON.parse(localStorage.getItem("tp-event-art-colors") || "{}")[event.id]).toBe(
      "#ef4444",
    );
    expect(JSON.parse(localStorage.getItem("tp-event-colors") || "{}")[event.id]).toBe("#16a34a");
    expect(JSON.parse(localStorage.getItem("tp-colors") || "{}")[event.id]).toBe("#ef4444");
    view.unmount();
    render(<EventGroup {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Event options for Autumn Open" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Theme color #16a34a" }).getAttribute("aria-pressed"),
      ).toBe("true"),
    );
  });

  it("keeps star and archive intents separate from navigation", () => {
    const onOpenEvent = vi.fn();
    const onToggleStar = vi.fn();
    const onArchiveEvent = vi.fn();
    render(
      <EventGroup
        event={event}
        tournaments={[]}
        onOpenEvent={onOpenEvent}
        onOpenTournament={vi.fn()}
        onToggleStar={onToggleStar}
        onArchiveEvent={onArchiveEvent}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Star Autumn Open" }));
    expect(onToggleStar).toHaveBeenCalledTimes(1);
    expect(onOpenEvent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Event options for Autumn Open" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Archive event" }));
    expect(onArchiveEvent).toHaveBeenCalledWith(event);
    expect(onOpenEvent).not.toHaveBeenCalled();
  });
});
