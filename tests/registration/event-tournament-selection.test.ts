// Event registration forms — tournament selection rules and wiring.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  buildTournamentOptions,
  sumSelectedEntryFees,
  validateEventTournamentSubmission,
} from "@/lib/registration/eventEntries";
import {
  DEFAULT_TOURNAMENT_SELECTION,
  checkSelectionCount,
  describeSelectionRule,
  filterAvailableTournaments,
  normalizeTournamentSelection,
  resolveSubmissionTournamentIds,
  toggleSelection,
} from "@/lib/registration/tournamentSelection";

const read = (path: string) => readFileSync(path, "utf8");

describe("tournament selection configuration", () => {
  it("falls back to defaults for empty or malformed configuration", () => {
    expect(normalizeTournamentSelection({})).toEqual(DEFAULT_TOURNAMENT_SELECTION);
    expect(normalizeTournamentSelection(null)).toEqual(DEFAULT_TOURNAMENT_SELECTION);
    expect(normalizeTournamentSelection({ mode: "nonsense", maxSelections: 0 })).toEqual(
      DEFAULT_TOURNAMENT_SELECTION,
    );
  });

  it("forces single mode to exactly one selection", () => {
    const config = normalizeTournamentSelection({ mode: "single", maxSelections: 5 });
    expect(config).toMatchObject({ mode: "single", minSelections: 1, maxSelections: 1 });
  });

  it("de-duplicates configured tournament ids", () => {
    const config = normalizeTournamentSelection({ tournamentIds: ["a", "a", "b", 7] });
    expect(config.tournamentIds).toEqual(["a", "b"]);
  });
});

describe("available tournaments", () => {
  const rows = [{ tournament_id: "a" }, { tournament_id: "b" }, { tournament_id: "c" }];

  it("offers every tournament when nothing is configured", () => {
    expect(filterAvailableTournaments(rows, DEFAULT_TOURNAMENT_SELECTION)).toHaveLength(3);
  });

  it("offers only the configured tournaments", () => {
    const config = normalizeTournamentSelection({ tournamentIds: ["a", "c"] });
    expect(filterAvailableTournaments(rows, config).map((r) => r.tournament_id)).toEqual([
      "a",
      "c",
    ]);
  });

  it("does not expose tournaments that are absent from the configured allow-list", () => {
    const config = normalizeTournamentSelection({ tournamentIds: ["gone"] });
    expect(filterAvailableTournaments(rows, config)).toEqual([]);
  });

  it("handles an event with no tournaments", () => {
    expect(filterAvailableTournaments([], DEFAULT_TOURNAMENT_SELECTION)).toEqual([]);
  });
});

describe("selection counts", () => {
  it("requires at least one tournament", () => {
    expect(checkSelectionCount(DEFAULT_TOURNAMENT_SELECTION, 0).ok).toBe(false);
    expect(checkSelectionCount(DEFAULT_TOURNAMENT_SELECTION, 1).ok).toBe(true);
    expect(checkSelectionCount(DEFAULT_TOURNAMENT_SELECTION, 4).ok).toBe(true);
  });

  it("enforces the maximum", () => {
    const config = normalizeTournamentSelection({ maxSelections: 2 });
    expect(checkSelectionCount(config, 2).ok).toBe(true);
    expect(checkSelectionCount(config, 3).ok).toBe(false);
  });

  it("does not require participant selection when the organizer assigns tournaments", () => {
    expect(checkSelectionCount(normalizeTournamentSelection({ mode: "none" }), 0).ok).toBe(true);
  });

  it("enforces a minimum above one", () => {
    const config = normalizeTournamentSelection({ minSelections: 2 });
    expect(checkSelectionCount(config, 1).ok).toBe(false);
    expect(checkSelectionCount(config, 2).ok).toBe(true);
  });

  it("describes the rule for participants", () => {
    expect(describeSelectionRule(normalizeTournamentSelection({ mode: "single" }))).toContain(
      "one",
    );
    expect(describeSelectionRule(normalizeTournamentSelection({ maxSelections: 2 }))).toContain(
      "up to 2",
    );
  });
});

describe("server event submission selection validation", () => {
  const single = normalizeTournamentSelection({ mode: "single" });
  const multiple = normalizeTournamentSelection({ mode: "multiple" });
  const noChoice = normalizeTournamentSelection({ mode: "none" });
  const tournaments = buildTournamentOptions(
    [1, 2].map((number) => ({
      tournament_id: `tournament-${number}`,
      name: `Tournament ${number}`,
      slug: `tournament-${number}`,
      token: `token-${number}`,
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
  const paidOptions = tournaments.map((option, index) => ({
    ...option,
    entry_fee: index === 0 ? 125 : 250,
  }));

  it("blocks a missing selection in exactly-one mode", () => {
    const result = validateEventTournamentSubmission(tournaments, [], single);
    expect(result).toMatchObject({
      ok: false,
      code: "REGISTRATION_NO_TOURNAMENT_SELECTED",
      message: "Select one tournament to continue.",
    });
  });

  it("accepts one paid tournament and preserves its actual fee", () => {
    const id = paidOptions[0]!.tournament_id;
    const result = validateEventTournamentSubmission(paidOptions, [id], single);
    expect(result).toMatchObject({ ok: true, tournamentIds: [id] });
    expect(sumSelectedEntryFees(paidOptions, result.tournamentIds)).toMatchObject({
      amount: 125,
      currency: "INR",
    });
  });

  it("rejects multiple tournaments in exactly-one mode", () => {
    const ids = tournaments.slice(0, 2).map((option) => option.tournament_id);
    expect(validateEventTournamentSubmission(tournaments, ids, single)).toMatchObject({
      ok: false,
      code: "REGISTRATION_INVALID",
      message: "Choose one tournament only.",
    });
  });

  it("blocks missing one-or-more selection and prices multiple valid picks together", () => {
    expect(validateEventTournamentSubmission(tournaments, [], multiple).ok).toBe(false);
    const ids = paidOptions.slice(0, 2).map((option) => option.tournament_id);
    const result = validateEventTournamentSubmission(paidOptions, ids, multiple);
    expect(result.ok).toBe(true);
    expect(sumSelectedEntryFees(paidOptions, result.tournamentIds).amount).toBe(375);
  });

  it("keeps organizer-assigned mode valid without participant picks", () => {
    expect(validateEventTournamentSubmission([], [], noChoice)).toMatchObject({
      ok: true,
      tournamentIds: [],
    });
    expect(
      validateEventTournamentSubmission(tournaments, [tournaments[0]!.tournament_id], noChoice),
    ).toMatchObject({ ok: false, code: "REGISTRATION_TOURNAMENT_INELIGIBLE" });
  });

  it("rejects unavailable and unrelated tournament ids", () => {
    const unavailable = { ...tournaments[0]!, selectable: false, reason: "Entries are closed." };
    expect(
      validateEventTournamentSubmission([unavailable], [unavailable.tournament_id], single),
    ).toMatchObject({ ok: false, code: "REGISTRATION_TOURNAMENT_INELIGIBLE" });
    expect(validateEventTournamentSubmission(tournaments, ["not-in-event"], single)).toMatchObject({
      ok: false,
      code: "REGISTRATION_TOURNAMENT_INELIGIBLE",
    });
  });

  it("rejects a direct server submission with no required tournament", () => {
    const result = validateEventTournamentSubmission(tournaments, [], single);
    expect(result.ok).toBe(false);
    expect(result.code).toBe("REGISTRATION_NO_TOURNAMENT_SELECTED");
  });
});

describe("participant toggling", () => {
  it("replaces the pick in single mode", () => {
    const config = normalizeTournamentSelection({ mode: "single" });
    expect(toggleSelection(config, ["a"], "b")).toEqual(["b"]);
    expect(toggleSelection(config, ["a"], "a")).toEqual([]);
  });

  it("adds picks in multiple mode until the maximum", () => {
    const config = normalizeTournamentSelection({ maxSelections: 2 });
    expect(toggleSelection(config, ["a"], "b")).toEqual(["a", "b"]);
    expect(toggleSelection(config, ["a", "b"], "c")).toEqual(["a", "b"]);
  });
});

describe("submission tournament ids", () => {
  const tournaments = [
    { tournament_id: "tournament-a" },
    { tournament_id: "tournament-b" },
    { tournament_id: "tournament-c" },
  ];

  it("automatically carries the real id when exactly one tournament is eligible", () => {
    expect(resolveSubmissionTournamentIds([tournaments[0]!], [])).toEqual(["tournament-a"]);
  });

  it("does not preselect a single-mode tournament when an explicit choice is required", () => {
    expect(resolveSubmissionTournamentIds([tournaments[0]!], [], false)).toEqual([]);
  });

  it("preserves valid single and multiple selections", () => {
    expect(resolveSubmissionTournamentIds(tournaments, ["tournament-b"])).toEqual(["tournament-b"]);
    expect(resolveSubmissionTournamentIds(tournaments, ["tournament-c", "tournament-a"])).toEqual([
      "tournament-c",
      "tournament-a",
    ]);
  });

  it("removes stale and duplicate ids without inventing a multi-event selection", () => {
    expect(
      resolveSubmissionTournamentIds(tournaments, ["missing", "tournament-b", "tournament-b"]),
    ).toEqual(["tournament-b"]);
    expect(resolveSubmissionTournamentIds(tournaments, [])).toEqual([]);
  });

  it("remains compatible with minimum and maximum selection checks", () => {
    const ids = resolveSubmissionTournamentIds(tournaments, ["tournament-a", "tournament-c"]);
    expect(
      checkSelectionCount(normalizeTournamentSelection({ minSelections: 2 }), ids.length).ok,
    ).toBe(true);
    expect(
      checkSelectionCount(normalizeTournamentSelection({ maxSelections: 1 }), ids.length).ok,
    ).toBe(false);
  });
});

describe("wiring", () => {
  it("stores the configuration additively on registration_forms", () => {
    const sql = read("db/migrations/20260863000000_registration_form_tournament_selection.sql");
    expect(sql).toContain("add column if not exists tournament_selection jsonb");
    expect(sql).not.toMatch(/drop table|delete from/i);
  });

  it("uses the SAME builder for event and tournament forms", () => {
    const route = read("src/routes/_authenticated/registrations.$formId.form.tsx");
    expect(route).toContain("RegistrationBuilderPanel");
    // Tournament coverage and the closing date live on the Details step, the
    // rules and capacity on Entry fee & rules — the builder itself is shared.
    const details = read("src/routes/_authenticated/registrations.$formId.details.tsx");
    expect(details).toContain("EventTournamentSelectionPanel");
    const fee = read("src/routes/_authenticated/registrations.$formId.fee.tsx");
    expect(fee).toContain("RegistrationSettingsPanel");
  });

  it("persists event forms through the shared form service", () => {
    const service = read("src/services/registration/registrationForms.functions.ts");
    expect(service).toContain("tournament_selection");
    expect(service).toContain(
      'const column = target.form_id ? "id" : target.event_id ? "event_id" : "tournament_id"',
    );
    // A standalone tournament still links back to its form; an event never does.
    expect(service).toContain("if (input.tournament_id) {");
  });

  it("enforces the rules on the anonymous write path", () => {
    const service = read("src/services/registration/publicEventRegistration.functions.ts");
    expect(service).toContain("filterAvailableTournaments");
    expect(service).toContain("validateEventTournamentSubmission");
  });

  it("keeps the public selector on the existing component", () => {
    const route = read("src/routes/register.event.$slug.tsx");
    expect(route).toContain("toggleSelection(view.selection");
    expect(route).toContain("describeSelectionRule");
    expect(route).toContain("tournamentIds: submissionTournamentIds");
    expect(route).toContain("selectedIds: submissionTournamentIds");
  });

  it("uses the same authoritative ids on the canonical registration route", () => {
    const route = read("src/components/registration/public/PublicRegistrationFlow.tsx");
    expect(route).toContain("tournamentIds: submissionTournamentIds");
    expect(route).toContain("selectedIds: submissionTournamentIds");
  });
});
