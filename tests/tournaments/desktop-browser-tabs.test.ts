import { describe, expect, it } from "vitest";
import { desktopTournamentTabFilters } from "@/lib/tournaments/browser-filters";

describe("desktop tournament tab selection", () => {
  it("defaults All to active rows", () => {
    expect(desktopTournamentTabFilters("all")).toEqual({ filter: "all", archiveFilter: "active" });
  });

  it("shows only archived events and standalone tournaments in Archived", () => {
    expect(desktopTournamentTabFilters("archived")).toEqual({
      filter: "all",
      archiveFilter: "archived",
    });
  });

  it("returns to active rows when a type is selected", () => {
    expect(desktopTournamentTabFilters("events")).toEqual({
      filter: "events",
      archiveFilter: "active",
    });
    expect(desktopTournamentTabFilters("standalone")).toEqual({
      filter: "standalone",
      archiveFilter: "active",
    });
  });
});
