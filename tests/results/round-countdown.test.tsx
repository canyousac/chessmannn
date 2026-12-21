// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RoundCountdown } from "@/components/rounds/RoundCountdown";

afterEach(cleanup);

describe("Round countdown preserves persisted scheduling", () => {
  it("collapsing and expanding never cancels or edits the saved timer", () => {
    const cancel = vi.fn();
    const edit = vi.fn();
    render(
      <RoundCountdown
        remaining={300000}
        duration={600000}
        label="Starts in"
        onCancel={cancel}
        onEdit={edit}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hide · 9s" }));
    fireEvent.click(screen.getByRole("button", { name: "Show timer, 00:05:00 left" }));
    expect(cancel).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Edit timer" }));
    expect(edit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel timer" }));
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("counts the Hide label down each second and auto-collapses after 9s", () => {
    vi.useFakeTimers();
    render(<RoundCountdown remaining={300000} duration={600000} label="Starts in" />);
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByRole("button", { name: "Hide · 8s" })).toBeTruthy();
    for (let i = 0; i < 9; i++) act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByRole("button", { name: "Show timer, 00:05:00 left" })).toBeTruthy();
    vi.useRealTimers();
  });

  it("blocks timer mutations while the existing operation is pending", () => {
    const cancel = vi.fn();
    const edit = vi.fn();
    render(
      <RoundCountdown
        remaining={300000}
        duration={600000}
        label="Starts in"
        busy
        onCancel={cancel}
        onEdit={edit}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit timer" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel timer" }));
    expect(cancel).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
  });
});
