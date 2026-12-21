// @vitest-environment jsdom
/**
 * Delete entry points and the shared typed-DELETE confirmation behaviour.
 *
 * The confirmation surface is exercised for real (button disabled until the
 * exact keyword is typed, loading state, no double submission), while the
 * list/detail screens are checked for the presence of the shared delete action
 * so no surface quietly loses it or grows a second implementation.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

import { PermanentDeleteDialog } from "@/components/common/PermanentDeleteDialog";

// This suite renders the dialog in several tests; unmount between them.
afterEach(cleanup);

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

function renderDialog(overrides: Partial<React.ComponentProps<typeof PermanentDeleteDialog>> = {}) {
  const onConfirm = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <PermanentDeleteDialog
      open
      onOpenChange={onOpenChange}
      title="Delete tournament?"
      targetName="UNPUZZLE CLUB AGE CATEGORY TOURNAMENT"
      description="This will permanently delete this tournament and all of it's data."
      confirmLabel="Delete tournament"
      onConfirm={onConfirm}
      {...overrides}
    />,
  );
  return {
    onConfirm,
    onOpenChange,
    input: () => screen.getByLabelText('To confirm, type "DELETE"') as HTMLInputElement,
    confirm: () =>
      screen.getByRole("button", {
        name: (overrides.confirmLabel as string) ?? "Delete tournament",
      }) as HTMLButtonElement,
    cancel: () => screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement,
  };
}

describe("permanent delete confirmation", () => {
  it("shows only the record name and short consequence", () => {
    renderDialog();
    expect(screen.getByText("UNPUZZLE CLUB AGE CATEGORY TOURNAMENT")).toBeTruthy();
    expect(
      screen.getByText("This will permanently delete this tournament and all of it's data."),
    ).toBeTruthy();
    expect(screen.queryByText(/Rounds: 8/)).toBeNull();
    expect(screen.queryByText(/Payments: 6/)).toBeNull();
    expect(screen.queryByText("You are about to permanently delete:")).toBeNull();
    expect(screen.queryByText("This action cannot be undone.")).toBeNull();
    expect(screen.queryByText(/Players in your organization/)).toBeNull();
  });

  it("keeps long record names inside the scrollable message area", () => {
    const longName = "A VERY LONG EVENT NAME ".repeat(12).trim();
    renderDialog({ targetName: longName });
    const name = screen.getByText(longName);
    expect(name.className).toContain("break-words");
    expect(name.closest("[class*='overflow-y-auto']")).toBeTruthy();
  });

  it("keeps confirmation controls together in a fixed footer", () => {
    const { input, confirm, cancel } = renderDialog();
    const footer = confirm().closest("[class*='border-t']");
    expect(footer).toBeTruthy();
    expect(footer?.contains(cancel())).toBe(true);
    expect(footer?.className).toContain("border-t");
    expect(footer?.contains(input())).toBe(false);
  });

  it("uses one prominent confirmation input in its own divided section", () => {
    const { input } = renderDialog();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(input().placeholder).toBe("DELETE");
    expect(input().className).toContain("h-11");
    expect(screen.getByTestId("permanent-delete-confirmation").className).toContain("border-t");
  });

  it("closes from Cancel and omits the top-right close button", () => {
    const first = renderDialog();
    fireEvent.click(first.cancel());
    expect(first.onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("keeps the destructive button disabled until DELETE is typed", () => {
    const { input, confirm, onConfirm } = renderDialog();
    expect(confirm().disabled).toBe(true);
    fireEvent.click(confirm());
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.change(input(), { target: { value: "DELETE" } });
    expect(confirm().disabled).toBe(false);
    fireEvent.click(confirm());
    expect(onConfirm).toHaveBeenCalledWith("DELETE");
  });

  it("rejects delete, Delete, DELET and surrounding whitespace", () => {
    const { input, confirm, onConfirm } = renderDialog();
    for (const value of ["delete", "Delete", "DELET", "DELETE ", " DELETE", "DELETEE"]) {
      fireEvent.change(input(), { target: { value } });
      expect(confirm().disabled).toBe(true);
      fireEvent.click(confirm());
    }
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("locks the whole dialog and blocks a second submission while deleting", () => {
    const { input, confirm, cancel, onConfirm, onOpenChange } = renderDialog({ busy: true });
    expect(input().disabled).toBe(true);
    expect(cancel().disabled).toBe(true);
    expect(confirm().disabled).toBe(true);
    fireEvent.click(confirm());
    fireEvent.click(confirm());
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(cancel());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("leaves the dialog open after confirming so a failure stays readable in place", () => {
    const { input, confirm, onOpenChange } = renderDialog();
    fireEvent.change(input(), { target: { value: "DELETE" } });
    fireEvent.click(confirm());
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe("delete entry points", () => {
  const surfaces: readonly [string, string, readonly string[]][] = [
    [
      "tournament list",
      "src/components/tournaments/TournamentsBrowser.tsx",
      ["Delete tournament", "Delete event"],
    ],
    [
      "tournaments page",
      "src/components/workspace/TournamentsPage.tsx",
      [
        "TournamentPermanentDeleteDialog",
        "EventPermanentDeleteDialog",
        "deleteTournament",
        "deleteEvent",
        "confirmation",
      ],
    ],
    [
      "tournament detail",
      "src/components/workspace/TournamentDashboard.tsx",
      ["TournamentPermanentDeleteDialog", "deleteTournament", "confirmation"],
    ],
    [
      "mobile tournament cards",
      "src/components/tournaments/mobile/MobileTournamentsList.tsx",
      ["onDelete", "onDeleteEvent"],
    ],
    [
      "event list (now on the Tournaments page)",
      "src/components/workspace/TournamentsPage.tsx",
      ["EventPermanentDeleteDialog", "confirmation"],
    ],
    [
      "event detail",
      "src/routes/_authenticated/events.$id.tsx",
      ["EventPermanentDeleteDialog", "deleteEvent", "confirmation"],
    ],
    [
      "event details section",
      "src/components/events/EventDetailsPanel.tsx",
      ["Delete event", "Archive event", "onDelete"],
    ],
    [
      "registration list",
      "src/routes/_authenticated/registrations.index.tsx",
      ["RegistrationPermanentDeleteDialog", "deleteRegistrationForm", "confirmation"],
    ],
    [
      "registration workspace",
      "src/routes/_authenticated/registrations.$formId.tsx",
      ["RegistrationPermanentDeleteDialog", "deleteRegistrationForm", "confirmation"],
    ],
    [
      "mobile registration cards",
      "src/components/registration/mobile/MobileRegistrationsList.tsx",
      ["onDelete"],
    ],
  ];

  for (const [name, path, needles] of surfaces) {
    it(`exposes the shared delete action on the ${name}`, () => {
      const source = read(path);
      for (const needle of needles) expect(source).toContain(needle);
    });
  }

  it("uses one confirmation component for every record type, desktop and mobile", () => {
    const wrappers = read("src/components/deletion/PermanentDeleteDialogs.tsx");
    for (const name of [
      "TournamentPermanentDeleteDialog",
      "EventPermanentDeleteDialog",
      "RegistrationPermanentDeleteDialog",
    ]) {
      expect(wrappers).toContain(`export function ${name}`);
    }
    // All three render the same dialog and read real counts from the server.
    expect(wrappers.match(/<PermanentDeleteDialog/g)?.length).toBe(3);
    expect(wrappers).toContain("getTournamentDeletionImpact");
    expect(wrappers).toContain("getEventDeletionImpact");
    expect(wrappers).toContain("getRegistrationFormDeletionImpact");
  });

  it("shows concise consequences without exposing dependency counts", () => {
    const wrappers = read("src/components/deletion/PermanentDeleteDialogs.tsx");
    expect(wrappers).toContain(
      "This will permanently delete this event, its tournaments, and all data belonging to them.",
    );
    expect(wrappers).toContain(
      "This will permanently delete this tournament and all of it's data.",
    );
    expect(wrappers).toContain(
      "This will permanently delete this registration and its submitted data.",
    );
    expect(wrappers).toContain('title="Delete tournament?"');
    expect(wrappers).toContain('title="Delete event?"');
    expect(wrappers).toContain('title="Delete registration?"');
    expect(wrappers).not.toContain("Players in your organization");
    expect(wrappers).not.toContain("The tournament or event will not be deleted.");
    expect(wrappers).not.toContain("impactLines=");
    expect(wrappers).not.toContain("deletionImpactLines");
    expect(wrappers).not.toContain("paymentWarningSentence");
  });

  it("reuses the shared delete action on mobile instead of a second implementation", () => {
    const list = read("src/components/tournaments/mobile/MobileTournamentsList.tsx");
    const page =
      read("src/routes/_authenticated/workspace.tournaments.index.tsx") +
      read("src/components/workspace/TournamentsPage.tsx");
    // The mobile list only raises intent; the mutation lives on the page.
    expect(list).not.toContain("useMutation");
    expect(list).not.toContain("deleteTournament(");
    expect(page).toContain("setTournamentToDelete");
    expect(page).toContain("setEventToDelete");
  });

  it("refreshes the affected lists after a successful deletion", () => {
    const page =
      read("src/routes/_authenticated/workspace.tournaments.index.tsx") +
      read("src/components/workspace/TournamentsPage.tsx");
    expect(page).toContain('qc.invalidateQueries({ queryKey: ["tournaments"] })');
    expect(page).toContain('qc.invalidateQueries({ queryKey: ["events"] })');
  });
});
