// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { DateRangeField } from "@/components/ui/date-range-field";

// Radix Popover needs a stable matchMedia implementation in jsdom.
beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({ matches: false, media: query })),
  });
  // Radix popper positioning needs ResizeObserver, which jsdom lacks.
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function Harness() {
  const [range, setRange] = useState<{ start: string | null; end: string | null }>({
    start: null,
    end: null,
  });
  return (
    <DateRangeField start={range.start} end={range.end} minDate="2026-01-01" onChange={setRange} />
  );
}

// Radix portals the popover into document.body, so query there.
function openPicker() {
  fireEvent.click(screen.getByRole("button", { name: /Select start and end date|→/ }));
  return document.body.querySelector('[role="dialog"]');
}

describe("DateRangeField auto-close", () => {
  it("keeps the popover open after only the start date is picked", () => {
    render(<Harness />);
    openPicker();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Jan 10, 2026" }));
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    expect(screen.getByText("Select the end date")).toBeTruthy();
  });

  it("closes automatically once both start and end dates are picked", async () => {
    render(<Harness />);
    openPicker();

    fireEvent.click(screen.getByRole("button", { name: "Jan 10, 2026" }));
    fireEvent.click(screen.getByRole("button", { name: "Jan 12, 2026" }));

    await waitFor(() => {
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    });
  });

  it("closes when the end date lands before the start date (range completes)", async () => {
    render(<Harness />);
    openPicker();

    fireEvent.click(screen.getByRole("button", { name: "Jan 12, 2026" }));
    fireEvent.click(screen.getByRole("button", { name: "Jan 10, 2026" }));

    await waitFor(() => {
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    });
  });
});
