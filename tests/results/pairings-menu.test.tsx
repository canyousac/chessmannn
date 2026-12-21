// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PairingsTable } from "@/components/rounds/PairingsTable";
import type { PairingRow } from "@/services/round/rounds.mappers";

vi.mock("@/components/players/PlayerAvatar", () => ({ PlayerAvatar: () => null }));

afterEach(cleanup);

const pairing: PairingRow = {
  id: "p1",
  board_number: 2,
  white_player_id: null,
  black_player_id: null,
  white: null,
  black: null,
  is_manual: false,
  is_bye: false,
  result: null,
};

function show(pending = false) {
  const save = vi.fn();
  render(
    <PairingsTable
      pairings={[pairing]}
      resultsEnabled
      onResultChange={save}
      pendingIds={{ p1: pending }}
    />,
  );
  return { trigger: screen.getByRole("button", { name: "Special result for board 2" }), save };
}

// jsdom has no PointerEvent constructor; preserve pointer fields for React.
function pointer(target: HTMLElement, type: string, pointerType = "touch", x = 20, y = 20) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: x,
    clientY: y,
  });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(target, event);
}

describe("Board special result menu", () => {
  it("keeps primary buttons saving their exact result codes", () => {
    const { save } = show();
    const buttons = within(screen.getByRole("group", { name: "Result for board 2" })).getAllByRole(
      "button",
    );
    buttons.forEach((button) => fireEvent.click(button));
    expect(save.mock.calls).toEqual([
      ["p1", "1-0"],
      ["p1", "0.5-0.5"],
      ["p1", "0-1"],
    ]);
  });

  it("offers only special results, each saving the existing result code", async () => {
    const { trigger, save } = show();
    pointer(trigger, "pointerdown", "mouse");
    const items = within(await screen.findByRole("menu")).getAllByRole("menuitem");
    expect(items).toHaveLength(3);
    fireEvent.click(items[0]);
    expect(save).toHaveBeenCalledWith("p1", "forfeit_w");
    pointer(trigger, "pointerdown", "mouse");
    fireEvent.click(within(await screen.findByRole("menu")).getAllByRole("menuitem")[1]);
    expect(save).toHaveBeenCalledWith("p1", "forfeit_b");
    pointer(trigger, "pointerdown", "mouse");
    fireEvent.click(within(await screen.findByRole("menu")).getAllByRole("menuitem")[2]);
    expect(save).toHaveBeenCalledWith("p1", "unplayed");
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("waits for an intentional touch tap before opening", async () => {
    const { trigger } = show();
    pointer(trigger, "pointerdown");
    expect(screen.queryByRole("menu")).toBeNull();
    pointer(trigger, "pointerup");
    fireEvent.click(trigger);
    expect(await screen.findByRole("menu")).toBeTruthy();
  });

  it("does not open after a scroll gesture, even if a click follows", () => {
    const { trigger } = show();
    pointer(trigger, "pointerdown");
    pointer(trigger, "pointermove", "touch", 20, 70);
    pointer(trigger, "pointerup", "touch", 20, 70);
    fireEvent.click(trigger);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("does not open a cancelled scroll, and the next tap still opens", async () => {
    const { trigger } = show();
    pointer(trigger, "pointerdown");
    pointer(trigger, "pointercancel");
    fireEvent.click(trigger);
    expect(screen.queryByRole("menu")).toBeNull();
    pointer(trigger, "pointerdown");
    pointer(trigger, "pointerup");
    fireEvent.click(trigger);
    expect(await screen.findByRole("menu")).toBeTruthy();
  });

  it("preserves keyboard menu access", async () => {
    const { trigger } = show();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(await screen.findByRole("menu")).toBeTruthy();
  });

  it("keeps pending boards locked for touch", () => {
    const { trigger, save } = show(true);
    pointer(trigger, "pointerdown");
    pointer(trigger, "pointerup");
    fireEvent.click(trigger);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
});
