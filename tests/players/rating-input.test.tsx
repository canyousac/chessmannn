// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

afterEach(cleanup);
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";

// ResponsiveDialog may rely on media queries; stub matchMedia for jsdom.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function renderForm() {
  const onSubmit = vi.fn();
  const utils = render(
    <QueryClientProvider client={new QueryClient()}>
      <PlayerFormDialog open onOpenChange={() => {}} clubs={[]} onSubmit={onSubmit} />
    </QueryClientProvider>,
  );
  const rating = document.querySelector<HTMLInputElement>("#prating");
  if (!rating) throw new Error("rating input not found");
  const form = rating.closest("form");
  if (!form) throw new Error("form not found");
  return { rating, form, onSubmit, ...utils };
}

describe("PlayerFormDialog rating input", () => {
  it("starts at 0 and can be fully cleared", () => {
    const { rating } = renderForm();
    expect(rating.value).toBe("0");
    fireEvent.change(rating, { target: { value: "" } });
    expect(rating.value).toBe("");
  });

  it("typing after clearing does not keep a leading 0", () => {
    const { rating } = renderForm();
    fireEvent.change(rating, { target: { value: "" } });
    fireEvent.change(rating, { target: { value: "9" } });
    expect(rating.value).toBe("9");
  });

  it("submits 0 (unrated) when the field is left empty", () => {
    const { rating, form, onSubmit } = renderForm();
    const name = form.querySelector("#pname");
    if (!name) throw new Error("Name input not found");
    fireEvent.change(name, { target: { value: "Test Player" } });
    fireEvent.change(rating, { target: { value: "" } });
    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ rating: 0 }));
  });

  it("submits the typed rating", () => {
    const { rating, form, onSubmit } = renderForm();
    const name = form.querySelector("#pname");
    if (!name) throw new Error("Name input not found");
    fireEvent.change(name, { target: { value: "Test Player" } });
    fireEvent.change(rating, { target: { value: "1850" } });
    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ rating: 1850 }));
  });
});
