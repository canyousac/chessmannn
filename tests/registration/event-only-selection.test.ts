// "Participants cannot choose a tournament" (mode 'none'): event-only
// registration, organizer assigns tournaments later.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildTournamentOptions } from "@/lib/registration/eventEntries";
import {
  DEFAULT_TOURNAMENT_SELECTION,
  filterAvailableTournaments,
  isEventOnlySelection,
  normalizeTournamentSelection,
  resolveSubmissionTournamentIds,
} from "@/lib/registration/tournamentSelection";
import { tournamentSelectionSchema } from "@/services/registration/registrationForms.schema";

const tournaments = buildTournamentOptions(
  [1, 2].map((n) => ({
    tournament_id: `00000000-0000-0000-0000-00000000000${n}`,
    name: `T${n}`,
    slug: `t-${n}`,
    token: `token-${n}`,
    capacity: null,
    waitlist_enabled: false,
    opens_at: null,
    closes_at: null,
    entry_fee: 0,
    currency: "INR",
    consumed: 0,
    waiting: 0,
    full: false,
  })),
);

describe("event-only tournament selection", () => {
  it("saves and reloads the third option", () => {
    const saved = tournamentSelectionSchema.parse({ mode: "none" });
    const reloaded = normalizeTournamentSelection(JSON.parse(JSON.stringify(saved)));
    expect(reloaded.mode).toBe("none");
    expect(isEventOnlySelection(reloaded)).toBe(true);
  });

  it("never maps existing forms to the new option", () => {
    expect(normalizeTournamentSelection({}).mode).toBe("multiple");
    expect(normalizeTournamentSelection({ mode: "single" }).mode).toBe("single");
    expect(normalizeTournamentSelection({ mode: "bogus" }).mode).toBe("multiple");
    expect(DEFAULT_TOURNAMENT_SELECTION.mode).toBe("multiple");
  });

  it("hides every tournament from the public selector", () => {
    const config = normalizeTournamentSelection({ mode: "none" });
    expect(filterAvailableTournaments(tournaments, config)).toEqual([]);
  });

  it("does not automatically assign a tournament", () => {
    const config = normalizeTournamentSelection({ mode: "none" });
    const visible = filterAvailableTournaments(tournaments.slice(0, 1), config);
    expect(resolveSubmissionTournamentIds(visible, [])).toEqual([]);
  });

  it("keeps single and multiple options working", () => {
    expect(filterAvailableTournaments(tournaments, normalizeTournamentSelection({}))).toHaveLength(
      2,
    );
    expect(normalizeTournamentSelection({ mode: "single" }).maxSelections).toBe(1);
  });

  it("server write path rejects tournaments for event-only forms", () => {
    const sql = readFileSync(
      "db/migrations/20260970000000_event_form_no_tournament_selection.sql",
      "utf8",
    );
    expect(sql).toMatch(/if selection_mode = 'none' then/);
    expect(sql).toMatch(/REGISTRATION_TOURNAMENT_INELIGIBLE/);
  });
});
