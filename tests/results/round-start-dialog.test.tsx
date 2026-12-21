// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RoundStartDialog } from "@/components/rounds/RoundStartDialog";

afterEach(cleanup);

it("submits the five-minute preset", () => {
  const onSchedule = vi.fn();
  render(
    <RoundStartDialog
      roundNumber={1}
      busy={false}
      onSchedule={onSchedule}
      onDismiss={vi.fn()}
      onStartNow={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Schedule start" }));
  expect(onSchedule).toHaveBeenCalledWith(5);
});

it("submits the ten-minute preset", () => {
  const onSchedule = vi.fn();
  render(
    <RoundStartDialog
      roundNumber={1}
      busy={false}
      onSchedule={onSchedule}
      onDismiss={vi.fn()}
      onStartNow={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "10 min" }));
  fireEvent.click(screen.getByRole("button", { name: "Schedule start" }));
  expect(onSchedule).toHaveBeenCalledWith(10);
});

it("submits custom minutes", () => {
  const onSchedule = vi.fn();
  render(
    <RoundStartDialog
      roundNumber={1}
      busy={false}
      onSchedule={onSchedule}
      onDismiss={vi.fn()}
      onStartNow={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Custom" }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "17" } });
  fireEvent.click(screen.getByRole("button", { name: "Schedule start" }));
  expect(onSchedule).toHaveBeenCalledWith(17);
});

it("preserves immediate manual starting without scheduling", () => {
  const onStartNow = vi.fn();
  const onSchedule = vi.fn();
  render(
    <RoundStartDialog
      roundNumber={1}
      busy={false}
      onSchedule={onSchedule}
      onDismiss={vi.fn()}
      onStartNow={onStartNow}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Start now" }));
  expect(onStartNow).toHaveBeenCalledTimes(1);
  expect(onSchedule).not.toHaveBeenCalled();
});
