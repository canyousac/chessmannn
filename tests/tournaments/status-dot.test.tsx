// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StatusBadge } from "@/components/common/StatusBadge";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import {
  getTournamentDisplayStatus,
  type TournamentDisplayFacts,
} from "@/lib/tournaments/display-status";
import { resolvePublicEventDisplayStatus } from "@/services/events/event-helpers";

afterEach(cleanup);

function badge(statusFacts: TournamentDisplayFacts) {
  render(<TournamentStatusBadge tournament={statusFacts} />);
  const el = screen.getByText(/Published|Running|Closed|Offline|Archived/).closest("span")!;
  const dot = el.querySelector("[data-status-dot]")!;
  return { el, dot };
}

describe("TournamentStatusBadge status dot", () => {
  it("renders a green pulsing dot for Running", () => {
    const { el, dot } = badge({ status: "running", is_public: true });
    expect(el.getAttribute("data-tournament-status")).toBe("running");
    expect(el.textContent).toBe("Running");
    expect(dot.className).toContain("bg-success");
    expect(dot.className).toContain("status-dot-live");
  });

  it("renders a static amber dot for Published", () => {
    const { el, dot } = badge({ status: "draft", is_public: true });
    expect(el.getAttribute("data-tournament-status")).toBe("published");
    expect(el.textContent).toBe("Published");
    expect(dot.className).toContain("bg-warning");
    expect(dot.className).not.toContain("status-dot-live");
  });

  it("renders a static gray dot for Closed", () => {
    const { el, dot } = badge({ status: "finished", is_public: true });
    expect(el.getAttribute("data-tournament-status")).toBe("closed");
    expect(el.getAttribute("data-tone")).toBe("neutral");
    expect(el.textContent).toBe("Closed");
    expect(dot.className).toContain("bg-text-secondary");
    expect(dot.className).not.toContain("status-dot-live");
  });

  it("renders a hollow dot for Offline and keeps visibility priority", () => {
    // Running but taken offline: Offline must win over the lifecycle.
    const { el, dot } = badge({ status: "running", is_public: false });
    expect(el.getAttribute("data-tournament-status")).toBe("offline");
    expect(el.textContent).toBe("Offline");
    expect(dot.className).toContain("bg-transparent");
    expect(dot.className).toContain("border-text-muted");
    expect(dot.className).not.toContain("status-dot-live");
  });

  it("renders a muted gray dot for Archived", () => {
    const { el, dot } = badge({ status: "archived", is_public: true });
    expect(el.getAttribute("data-tournament-status")).toBe("archived");
    expect(el.textContent).toBe("Archived");
    expect(dot.className).toContain("bg-text-muted");
    expect(dot.className).not.toContain("status-dot-live");
  });

  it("keeps the text label next to the dot (dot is never the only signal)", () => {
    for (const facts of [
      { status: "running", is_public: true },
      { status: "draft", is_public: true },
      { status: "finished", is_public: true },
      { status: "running", is_public: false },
      { status: "archived", is_public: true },
    ]) {
      const { el, dot } = badge(facts);
      expect(dot.getAttribute("aria-hidden")).toBe("true");
      expect(el.textContent?.trim().length).toBeGreaterThan(0);
      cleanup();
    }
  });

  it("still resolves through the existing display-status calculation", () => {
    // Round progress makes a stored draft display as Running.
    expect(
      getTournamentDisplayStatus({
        status: "draft",
        is_public: true,
        num_rounds: 5,
        current_round: 2,
      }),
    ).toBe("running");
    const { el } = badge({ status: "draft", is_public: true, num_rounds: 5, current_round: 2 });
    expect(el.getAttribute("data-tournament-status")).toBe("running");
  });
});

describe("Shared StatusBadge (used by StatusPill on public pages)", () => {
  it("renders a pulsing dot for the resolved running status", () => {
    render(<StatusBadge domain="tournament" status="running" label="Running" />);
    const el = screen.getByText("Running").closest("span")!;
    const dot = el.querySelector("[data-status-dot]")!;
    expect(dot.className).toContain("status-dot-live");
    expect(dot.className).toContain("bg-text-success");
  });

  it("renders static dots for published/closed/archived and hollow for offline", () => {
    const cases: Array<[string, string, string]> = [
      ["published", "bg-text-success", "Published"],
      ["closed", "bg-text-secondary", "Closed"],
      ["archived", "bg-text-muted", "Archived"],
    ];
    for (const [status, dotClass, label] of cases) {
      render(<StatusBadge domain="tournament" status={status} label={label} />);
      const el = screen.getByText(label).closest("span")!;
      const dot = el.querySelector("[data-status-dot]")!;
      expect(dot.className).toContain(dotClass);
      expect(dot.className).not.toContain("status-dot-live");
      cleanup();
    }
    render(<StatusBadge domain="tournament" status="offline" label="Offline" />);
    const el = screen.getByText("Offline").closest("span")!;
    const dot = el.querySelector("[data-status-dot]")!;
    expect(dot.className).toContain("bg-transparent");
  });

  it("does not turn registration statuses into lifecycle statuses", () => {
    render(<StatusBadge domain="registration" status="approved" />);
    const el = screen.getByText("Approved").closest("span")!;
    expect(el.querySelector("[data-status-dot]")).toBeNull();
  });
});

describe("Event status dot follows the existing resolved event display status", () => {
  const section = (status: string, current_round = 0) => ({
    status,
    num_rounds: 5,
    current_round,
  });

  it("resolves Running when a section is running, even if the event row is stale", () => {
    expect(resolvePublicEventDisplayStatus("draft", [section("running")])).toBe("running");
  });

  it("resolves Closed only when every section is closed", () => {
    expect(
      resolvePublicEventDisplayStatus("running", [section("finished"), section("finished")]),
    ).toBe("closed");
    expect(
      resolvePublicEventDisplayStatus("running", [section("finished"), section("running")]),
    ).toBe("running");
  });

  it("resolves Archived from the event's own stored status", () => {
    expect(resolvePublicEventDisplayStatus("archived", [section("running")])).toBe("archived");
  });

  it("the resolved event status renders through the shared badge with matching dot", () => {
    const resolved = resolvePublicEventDisplayStatus("draft", [section("running")]);
    render(<StatusBadge domain="tournament" status={resolved} label="Running" />);
    const el = screen.getByText("Running").closest("span")!;
    expect(el.querySelector("[data-status-dot]")!.className).toContain("status-dot-live");
  });
});

describe("Reduced motion", () => {
  it("the pulse utility is disabled under prefers-reduced-motion in the stylesheet", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("src/styles.css", "utf8");
    const reducedBlock = css.slice(css.indexOf("prefers-reduced-motion"));
    expect(reducedBlock).toContain(".status-dot-live");
    expect(reducedBlock).toContain("animation: none");
  });
});
