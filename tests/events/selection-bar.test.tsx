// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { EventPlayerSelectionBar } from "@/components/events/EventPlayerSelectionBar";

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
afterEach(cleanup);
function setup(overrides = {}) {
  const actions = {
    onClear: vi.fn(),
    onAdd: vi.fn(),
    onApprove: vi.fn(),
    onCheckIn: vi.fn(),
    onExport: vi.fn(),
    onSelectMatching: vi.fn(),
    onRemove: vi.fn(),
    onAddToClub: vi.fn(),
    onCreateClub: vi.fn(),
  };
  render(
    <EventPlayerSelectionBar
      count={3}
      awaiting={1}
      assigned={1}
      matching={12}
      tournaments={[
        { id: "a", name: "Blitz Open", count: 8, adds: 2 },
        { id: "b", name: "Kingsman", count: 5, adds: 0 },
      ]}
      {...actions}
      {...overrides}
    />,
  );
  return actions;
}
describe("Event Players reference selection bar", () => {
  it("uses direct eligible check-in in tournament mode, without event-only actions", async () => {
    const actions = setup({ roster: true, awaiting: 0, checkInEligible: 2 });
    expect(screen.queryByRole("button", { name: "Add to tournament" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    expect(actions.onCheckIn).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: /Add to club/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Remove from tournament/ })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: /Select all 12 players/ }));
    expect(actions.onSelectMatching).toHaveBeenCalledOnce();
  });
  it("keeps restricted tournament selections free of club/export controls and locked check-in", async () => {
    setup({
      roster: true,
      checkInEligible: 0,
      onExport: undefined,
      onAddToClub: undefined,
      onCreateClub: undefined,
    });
    expect(screen.queryByRole("button", { name: "Check in" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: /Select all 12 players/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Export|club|Check in|Remove/ })).toBeNull();
  });
  it("shows contextual count, approval and accessible icon-only clear", () => {
    const actions = setup();
    expect(screen.getByText("3 selected")).toBeTruthy();
    expect(screen.getByText("1 awaiting approval")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve 1" }));
    expect(actions.onApprove).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(actions.onClear).toHaveBeenCalledOnce();
  });
  it("hides approval for selections without pending registrations", () => {
    setup({ awaiting: 0 });
    expect(screen.queryByText(/Approve/)).toBeNull();
  });
  it("opens assignment menu with live counts and disables already-entered choices", async () => {
    const actions = setup();
    const trigger = screen.getByRole("button", { name: "Add to tournament" });
    fireEvent.click(trigger);
    const item = await screen.findByRole("menuitem", { name: /Blitz Open/ });
    expect(screen.getByText("Adds 2 · 8 in it now · skips 1 awaiting")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Kingsman/ }).hasAttribute("data-disabled")).toBe(
      true,
    );
    fireEvent.click(item);
    expect(actions.onAdd).toHaveBeenCalledWith("a");
  });
  it("exports selection and offers select-all without deleting player records", async () => {
    const actions = setup();
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: /Select all 12 players/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Remove from tournament/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Export/ }));
    expect(actions.onExport).toHaveBeenCalledOnce();
  });
});

describe("selection popups on touch", () => {
  it("opens with a plain tap, toggles closed, and lists only removable tournaments", async () => {
    const actions = setup({
      awaiting: 0,
      removableTournaments: [{ id: "b", name: "Kingsman", selected: 1 }],
    });
    const more = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(more);
    expect(screen.getByRole("menu", { name: "More actions" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /^Check in/ })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: /Remove from tournament/ }));
    expect(screen.getByRole("menu", { name: "Remove from tournament" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Blitz Open/ })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: /Kingsman/ }));
    expect(actions.onRemove).toHaveBeenCalledWith("b");
    expect(screen.queryByRole("menu")).toBeNull();
    const add = screen.getByRole("button", { name: "Add to tournament" });
    fireEvent.click(add);
    expect(screen.getByRole("menu", { name: "Add to tournament" })).toBeTruthy();
    fireEvent.click(add);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
