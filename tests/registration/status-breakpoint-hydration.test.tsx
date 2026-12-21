// @vitest-environment jsdom

import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStatusBreakpoint } from "@/hooks/useStatusBreakpoint";

function BreakpointProbe() {
  return <div>{useStatusBreakpoint()}</div>;
}

describe("registration status breakpoint hydration", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("hydrates the server markup consistently and measures the mobile viewport before paint", async () => {
    const originalWidth = window.innerWidth;
    const originalVisualViewport = Object.getOwnPropertyDescriptor(window, "visualViewport");
    const visualViewport = new EventTarget();
    Object.defineProperty(window, "visualViewport", { configurable: true, value: visualViewport });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    const container = document.createElement("div");
    container.innerHTML = renderToString(<BreakpointProbe />);
    document.body.append(container);
    expect(container.textContent).toBe("desktop");

    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = hydrateRoot(container, <BreakpointProbe />);
    await act(async () => {});

    expect(container.textContent).toBe("mobile");
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/hydration failed|did not match/i);

    await act(async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 820 });
      window.visualViewport?.dispatchEvent(new Event("resize"));
    });
    expect(container.textContent).toBe("tablet");

    await act(async () => root.unmount());
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    if (originalVisualViewport) {
      Object.defineProperty(window, "visualViewport", originalVisualViewport);
    } else {
      Reflect.deleteProperty(window, "visualViewport");
    }
  });
});
