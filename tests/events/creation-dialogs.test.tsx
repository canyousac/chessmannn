// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { EventFormDialog } from "@/components/events/EventFormDialog";
import { TournamentForm } from "@/components/tournaments/TournamentForm";

const { listEventsSpy } = vi.hoisted(() => ({ listEventsSpy: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => listEventsSpy }));
vi.mock("@/services/events/events.functions", () => ({ listEvents: listEventsSpy }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function mobileViewport() {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn(() => ({ matches: true })),
  });
}

describe("creation popup presentation and mobile behavior", () => {
  it("uses the tournament presentation for events and still submits without dates", () => {
    mobileViewport();
    const onSubmit = vi.fn();
    render(<EventFormDialog open onOpenChange={vi.fn()} onSubmit={onSubmit} />);
    expect(screen.getByRole("dialog").className).toContain("tournament-create-dialog");
    const name = screen.getByLabelText(/Event name/);
    expect(document.activeElement).not.toBe(name);
    fireEvent.change(name, { target: { value: "Autumn Festival" } });
    fireEvent.click(screen.getByRole("button", { name: "Create", exact: true }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Autumn Festival",
        start_date: null,
        end_date: null,
        status: "draft",
      }),
    );
    expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty("slug");
  });

  it("preserves event Cancel and Close actions and pending state", () => {
    mobileViewport();
    const onOpenChange = vi.fn();
    render(<EventFormDialog open submitting onOpenChange={onOpenChange} onSubmit={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Create/ }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it("does not fetch an unused event picker or open the keyboard for mobile tournament creation", () => {
    mobileViewport();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TournamentForm open onOpenChange={vi.fn()} onSubmit={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(listEventsSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(screen.getByLabelText(/Tournament name/));
    fireEvent.click(screen.getByRole("button", { name: "More rounds" }));
    expect((screen.getByLabelText(/Rounds/) as HTMLInputElement).value).toBe("6");
    fireEvent.click(screen.getByRole("radio", { name: /Online/ }));
    expect((screen.getByRole("radio", { name: /Online/ }) as HTMLInputElement).checked).toBe(true);
  });

  it("disables desktop zoom and backdrop filtering for mobile creation sheets only", () => {
    const styles = readFileSync("src/styles/tournament-create.css", "utf8");
    expect(styles).toMatch(
      /@media \(max-width: 767px\)[\s\S]*?\.creation-dialog-overlay\s*\{\s*backdrop-filter: none;/,
    );
    expect(styles).toMatch(/\.tournament-create-dialog\[data-state\]\s*\{[\s\S]*?animation: none;/);
    expect(styles).toContain("overscroll-behavior-y: contain");
  });
});
