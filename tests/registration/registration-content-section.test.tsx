// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegistrationContentSection } from "@/components/registration/branding/RegistrationContentSection";

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("registration content reference", () => {
  it("loads saved values with formatting, counters and separate toolbars", async () => {
    render(
      <RegistrationContentSection
        about="**Chess**"
        terms="Arrive early"
        onAboutChange={vi.fn()}
        onTermsChange={vi.fn()}
      />,
    );
    const about = await screen.findByRole("textbox", { name: "About the event" });
    expect(about.querySelector("strong")?.textContent).toBe("Chess");
    expect(screen.getByRole("toolbar", { name: "About the event formatting" })).toBeTruthy();
    expect(screen.getByRole("toolbar", { name: "Terms & conditions formatting" })).toBeTruthy();
    await waitFor(() => expect(screen.getByText("5 characters")).toBeTruthy());
    expect(screen.getByText("12 characters")).toBeTruthy();
    expect(screen.getAllByText("Fits in four lines")).toHaveLength(2);
  });

  it("resets saved content without emitting new changes and accepts toolbar formatting", async () => {
    const onAboutChange = vi.fn();
    const props = { about: "Chess", terms: "", onAboutChange, onTermsChange: vi.fn() };
    const { rerender } = render(<RegistrationContentSection {...props} />);
    const about = await screen.findByRole("textbox", { name: "About the event" });
    about.focus();
    fireEvent.click(screen.getAllByRole("button", { name: "Bold", exact: true })[0]);
    expect(
      screen.getAllByRole("button", { name: "Bold", exact: true })[0].getAttribute("aria-pressed"),
    ).toBe("true");
    rerender(<RegistrationContentSection {...props} about="Reset description" />);
    await waitFor(() => expect(about.textContent).toBe("Reset description"));
    expect(onAboutChange).not.toHaveBeenCalled();
    expect(screen.getByText("Nothing shown yet")).toBeTruthy();
  });
});
