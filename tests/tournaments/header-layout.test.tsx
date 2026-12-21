// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children?: React.ReactNode }) => <a {...props}>{children}</a>,
}));
import { TournamentHeader } from "@/components/tournaments/TournamentHeader";
import type { Tournament } from "@/services/tournament/tournaments.functions";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      text: async () => '<svg xmlns="http://www.w3.org/2000/svg" />',
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tournament = {
  id: "t1",
  name: "more than 60 players",
  slug: "more-than-60-players",
  status: "finished",
  is_public: true,
  num_rounds: 3,
  current_round: 3,
  venue: null,
  start_date: null,
  end_date: null,
} as unknown as Tournament;

describe("TournamentHeader actions and appearance", () => {
  it("keeps attach and detach callbacks separate", () => {
    const attach = vi.fn();
    const detach = vi.fn();
    const view = render(
      <TournamentHeader tournament={tournament} playerCount={63} onAttachToEvent={attach} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Attach to event" }));
    expect(attach).toHaveBeenCalledTimes(1);
    expect(detach).not.toHaveBeenCalled();
    view.rerender(
      <TournamentHeader
        tournament={tournament}
        playerCount={63}
        event={{
          id: "event",
          name: "Weekend",
          city: null,
          venue: null,
          start_date: null,
          end_date: null,
        }}
        onDetachFromEvent={detach}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Detach from event" }));
    expect(detach).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledTimes(1);
  });
  it("does not expose structural actions to read-only viewers", () => {
    render(
      <TournamentHeader
        tournament={tournament}
        playerCount={63}
        canManageStructure={false}
        onAttachToEvent={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Attach to event" })).toBeNull();
  });
  it("restores the card's independent saved theme, artwork and artwork colour", async () => {
    localStorage.setItem("tp-colors", JSON.stringify({ t1: "#16a34a" }));
    localStorage.setItem("tp-art", JSON.stringify({ t1: "earthy_shapes" }));
    localStorage.setItem("tp-art-colors", JSON.stringify({ t1: "#ef4444" }));
    const { container } = render(
      <TournamentHeader
        tournament={tournament}
        playerCount={63}
        appearanceCards={[{ id: "other" }, { id: "t1" }]}
      />,
    );
    await waitFor(() =>
      expect(
        container.querySelector<HTMLElement>(".tp-detail")?.style.getPropertyValue("--c"),
      ).toBe("#16a34a"),
    );
    await waitFor(() =>
      expect(container.querySelector("img")?.getAttribute("data-art-id")).toBe("earthy_shapes"),
    );
    expect(JSON.parse(localStorage.getItem("tp-art-colors") || "{}").t1).toBe("#ef4444");
    expect(JSON.parse(localStorage.getItem("tp-colors") || "{}").t1).toBe("#16a34a");
  });
});
