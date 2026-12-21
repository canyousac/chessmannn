// @vitest-environment jsdom
// The empty event state must show the organizer the exact control the section
// header already shows — the same split button with the same menu — never a
// simpler look-alike.
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { EventPlayersEmpty } from "@/components/events/EventPlayersEmpty";
import { AddPlayerMenu } from "@/components/tournaments/AddPlayerMenu";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

afterEach(cleanup);

function renderEmptyWithSharedMenu() {
  const handlers = {
    onAddPlayer: vi.fn(),
    onAddFromClub: vi.fn(),
    onImportPlayers: vi.fn(),
    onAddExisting: vi.fn(),
  };
  render(
    <EventPlayersEmpty
      action={
        <AddPlayerMenu
          onAddPlayer={handlers.onAddPlayer}
          onAddFromClub={handlers.onAddFromClub}
          onImportPlayers={handlers.onImportPlayers}
          onAddExisting={handlers.onAddExisting}
        />
      }
    />,
  );
  return handlers;
}

describe("empty event state reuses the header's add-player control", () => {
  it("shows the split button, not a plain single button", () => {
    renderEmptyWithSharedMenu();

    expect(screen.getByRole("button", { name: "Add player" })).toBeInTheDocument();
    // Only the shared split control has this dropdown trigger.
    expect(screen.getByRole("button", { name: "More player options" })).toBeInTheDocument();
  });

  it("offers and fires every action the header menu offers", async () => {
    const handlers = renderEmptyWithSharedMenu();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "More player options" }));

    expect(await screen.findByRole("menuitem", { name: "Add from club" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Import players" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Add existing players" })).toBeInTheDocument();

    await user.click(screen.getByRole("menuitem", { name: "Add from club" }));
    expect(handlers.onAddFromClub).toHaveBeenCalledTimes(1);
  });

  it("keeps the single button where there is no tournament to enroll into", () => {
    render(<EventPlayersEmpty onAddPlayer={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Add player" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More player options" })).toBeNull();
  });
});

describe("the control is built once and handed to every empty state", () => {
  const workspace = read("src/components/events/EventPlayerWorkspace.tsx");
  const allPlayers = read("src/components/events/EventAllPlayersPanel.tsx");

  it("the workspace builds the split control once and re-renders that instance", () => {
    // One construction of the control (its handlers are wired a single time)…
    expect(workspace.match(/onImportPlayers=/g)?.length).toBe(1);
    // …and the header renders that instance rather than a second copy.
    expect(workspace).toContain("{addPlayerMenu}");
  });

  it("passes that same control to the All players panel and the section empty state", () => {
    expect(workspace).toContain("addPlayerAction={addPlayerMenu}");
    expect(workspace).toContain("action={addPlayerMenu}");
  });

  it("the All players panel forwards it into its empty state", () => {
    expect(allPlayers).toContain("action={addPlayerAction}");
  });
});
