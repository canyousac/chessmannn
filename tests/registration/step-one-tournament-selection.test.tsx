// @vitest-environment jsdom
// Public registration Step 1 (Player details) carries the event tournament
// selection: only for event forms with more than one enabled tournament, using
// the organizer's configured mode and limit.

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TournamentSelectionSection } from "@/components/registration/public/TournamentSelectionSection";
import { buildTournamentOptions } from "@/lib/registration/eventEntries";
import {
  filterAvailableTournaments,
  normalizeTournamentSelection,
  toggleSelection,
} from "@/lib/registration/tournamentSelection";

afterEach(cleanup);

function options(count: number) {
  return buildTournamentOptions(
    Array.from({ length: count }, (_, index) => ({
      tournament_id: `00000000-0000-0000-0000-00000000000${index + 1}`,
      name: index === 0 ? "KINGSMAN" : index === 1 ? "CASTLE & COFFEE" : `Tournament ${index + 1}`,
      slug: `t-${index + 1}`,
      token: `token-${index + 1}`,
      capacity: null,
      waitlist_enabled: false,
      opens_at: null,
      closes_at: null,
      entry_fee: 500,
      currency: "INR",
      consumed: 0,
      waiting: 0,
      full: false,
    })),
  );
}

describe("Step 1 tournament selection", () => {
  it("renders radio buttons when the organizer requires exactly one tournament", () => {
    const selection = normalizeTournamentSelection({ mode: "single" });
    render(
      <TournamentSelectionSection
        tournaments={options(2)}
        selection={selection}
        selectedIds={[]}
        onToggle={() => {}}
      />,
    );
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("renders checkboxes for multi-selection and blocks picks beyond the limit", async () => {
    const selection = normalizeTournamentSelection({ mode: "multiple", maxSelections: 2 });
    const onToggle = vi.fn();
    render(
      <TournamentSelectionSection
        tournaments={options(3)}
        selection={selection}
        selectedIds={[
          "00000000-0000-0000-0000-000000000001",
          "00000000-0000-0000-0000-000000000002",
        ]}
        onToggle={onToggle}
      />,
    );
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    expect(boxes[2]!.getAttribute("disabled")).not.toBeNull();
    await userEvent.click(boxes[0]!);
    expect(onToggle).toHaveBeenCalledWith("00000000-0000-0000-0000-000000000001");
  });

  it("shows the validation message when nothing is selected yet", () => {
    render(
      <TournamentSelectionSection
        tournaments={options(2)}
        selection={normalizeTournamentSelection({ mode: "single" })}
        selectedIds={[]}
        onToggle={() => {}}
        error="Select at least one tournament to enter."
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/select at least one tournament/i);
  });

  it("keeps single mode to one selection and respects a limit of two", () => {
    const single = normalizeTournamentSelection({ mode: "single" });
    expect(toggleSelection(single, ["a"], "b")).toEqual(["b"]);

    const limited = normalizeTournamentSelection({ mode: "multiple", maxSelections: 2 });
    expect(toggleSelection(limited, ["a", "b"], "c")).toEqual(["a", "b"]);
    expect(toggleSelection(limited, ["a"], "b")).toEqual(["a", "b"]);
  });

  it("shows only tournaments enabled on this event form", () => {
    const tournaments = options(2);
    const selection = normalizeTournamentSelection({
      mode: "multiple",
      tournamentIds: [tournaments[0]?.tournament_id],
      maxSelections: 2,
    });

    expect(filterAvailableTournaments(tournaments, selection).map((row) => row.name)).toEqual([
      "KINGSMAN",
    ]);
    expect(
      filterAvailableTournaments(tournaments, {
        ...selection,
        tournamentIds: ["00000000-0000-0000-0000-000000000099"],
      }),
    ).toEqual([]);
  });
});
