/**
 * Focused tests for permanent (cascade) deletion of tournaments, events and
 * registration forms.
 *
 * Three layers are covered:
 *  - the pure confirmation rule and the wording of the destructive dialog;
 *  - the ordered cascade helpers, driven against a recording fake client, which
 *    prove what is deleted, in which order, and what is never touched;
 *  - the server functions and migrations, whose source expresses the data
 *    safety contract (confirmation intent, authorization, organization scoping).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

import { assertPermanentDeleteConfirmed } from "@/lib/tournaments/delete-guards";
import {
  EMPTY_DELETION_IMPACT,
  PERMANENT_DELETE_KEYWORD,
  countPhrase,
  deletionImpactLines,
  eventDeletionSentence,
  isPermanentDeleteConfirmed,
  paymentWarningSentence,
  registrationDeletionSentence,
  tournamentDeletionSentence,
} from "@/lib/deletion/permanent-delete";
import {
  deleteEventRegistrationData,
  deleteRegistrationsOfForms,
  deleteTournamentsCascade,
} from "@/services/deletion/cascade";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const tournamentsFns = read("src/services/tournament/tournaments.functions.ts");
const eventsFns = read("src/services/events/events.functions.ts");
const formsFns = read("src/services/registration/registrationForms.functions.ts");
const tournamentsSql = read("db/migrations/20260729000500_tournaments.sql");
const registrationsSql = read("db/migrations/20260803000200_registrations.sql");
const paymentsSql = read("db/migrations/20260803001000_registration_payments.sql");

const sliceFrom = (source: string, marker: string, length = 2000) =>
  source.slice(source.indexOf(marker), source.indexOf(marker) + length);

const deleteTournamentSource = () => sliceFrom(tournamentsFns, "export const deleteTournament");
const deleteEventSource = () => sliceFrom(eventsFns, "export const deleteEvent");
const deleteFormSource = () => sliceFrom(formsFns, "export const deleteRegistrationForm");

/** Recording fake: captures every delete as `table:column:ids`. */
function recordingClient() {
  const deletes: string[] = [];
  const client = {
    from(table: string) {
      return {
        delete: () => ({
          in: (column: string, values: string[]) => {
            deletes.push(`${table}:${column}:${values.join(",")}`);
            return Promise.resolve({ error: null });
          },
        }),
      };
    },
  };
  return { deletes, client: client as unknown as SupabaseClient };
}

describe("typed DELETE confirmation", () => {
  it("accepts only the exact keyword", () => {
    expect(PERMANENT_DELETE_KEYWORD).toBe("DELETE");
    expect(isPermanentDeleteConfirmed("DELETE")).toBe(true);
  });

  it("rejects wrong case, partial input and stray whitespace without transforming it", () => {
    for (const input of ["delete", "Delete", "DELET", "DELETE ", " DELETE", "", null, undefined]) {
      expect(isPermanentDeleteConfirmed(input)).toBe(false);
    }
  });

  it("refuses an unconfirmed destructive request on the server", () => {
    expect(() => assertPermanentDeleteConfirmed("DELETE")).not.toThrow();
    for (const input of ["", "delete", "Delete", "DELET", "DELETE "]) {
      expect(() => assertPermanentDeleteConfirmed(input)).toThrow(/type delete to confirm/i);
    }
  });
});

describe("confirmation wording", () => {
  it("states the tournament and registration scope in plain language", () => {
    expect(tournamentDeletionSentence()).toMatch(/rounds, pairings and results/);
    expect(registrationDeletionSentence()).toMatch(/submissions and payment records/);
  });

  it("warns explicitly whenever payment records will be deleted", () => {
    expect(paymentWarningSentence(EMPTY_DELETION_IMPACT)).toBeNull();
    expect(paymentWarningSentence({ ...EMPTY_DELETION_IMPACT, payments: 6 })).toBe(
      "6 payment records will also be permanently deleted.",
    );
    expect(
      paymentWarningSentence({ ...EMPTY_DELETION_IMPACT, registrations: 12, payments: 6 }),
    ).toBe("12 registrations and 6 payment records will also be permanently deleted.");
    expect(countPhrase(1, "payment record")).toBe("1 payment record");
  });

  it("summarizes the real event contents from the counts it is given", () => {
    const sentence = eventDeletionSentence({
      tournaments: 2,
      rounds: 8,
      pairings: 120,
      registrationForms: 1,
      registrations: 18,
      payments: 6,
    });
    expect(sentence).toBe(
      "This event contains 2 tournaments, 1 registration form, 18 submissions and 6 payment records. All of this data will be permanently deleted.",
    );
  });

  it("itemizes only the dependencies that actually exist", () => {
    expect(
      deletionImpactLines({
        tournaments: 2,
        rounds: 8,
        pairings: 120,
        registrationForms: 1,
        registrations: 45,
        payments: 0,
      }),
    ).toEqual([
      "Tournaments: 2",
      "Rounds: 8",
      "Pairings: 120",
      "Registration forms: 1",
      "Registrations: 45",
    ]);
    expect(deletionImpactLines(EMPTY_DELETION_IMPACT)).toEqual([]);
  });
});

describe("cascade order", () => {
  it("deletes tournament-scoped registration data before the tournament rows", async () => {
    const { deletes, client } = recordingClient();
    await deleteTournamentsCascade(client, ["t1", "t2"]);
    expect(deletes).toEqual([
      "registrations:tournament_id:t1,t2",
      "registration_forms:tournament_id:t1,t2",
      "tournaments:id:t1,t2",
    ]);
  });

  it("never deletes players, club memberships or avatars", async () => {
    const { deletes, client } = recordingClient();
    await deleteTournamentsCascade(client, ["t1"]);
    await deleteEventRegistrationData(client, "e1");
    await deleteRegistrationsOfForms(client, ["f1"]);
    const tables = deletes.map((entry) => entry.split(":")[0]);
    expect(tables).not.toContain("players");
    expect(tables).not.toContain("club_members");
    expect(tables).not.toContain("player_avatars");
  });

  it("deletes a form's submissions so the restricted parent row can go", async () => {
    const { deletes, client } = recordingClient();
    await deleteRegistrationsOfForms(client, ["f1"]);
    expect(deletes).toEqual(["registrations:form_id:f1"]);
    expect(registrationsSql).toMatch(
      /form_id uuid not null references public\.registration_forms\(id\) on delete restrict/i,
    );
  });

  it("relies on the database cascade for payments instead of a second delete path", () => {
    expect(paymentsSql).toMatch(
      /registration_id uuid not null unique references public\.registrations\(id\) on delete cascade/i,
    );
  });

  it("does nothing at all when there is nothing attached", async () => {
    const { deletes, client } = recordingClient();
    await deleteTournamentsCascade(client, []);
    await deleteRegistrationsOfForms(client, []);
    expect(deletes).toEqual([]);
  });
});

describe("tournament deletion", () => {
  const source = deleteTournamentSource();

  it("requires an authenticated, authorized organizer", () => {
    expect(source).toContain(".middleware([requireSupabaseAuth])");
    expect(source).toContain('authorizeTournamentOperation(context, data.id, "overview.update")');
    expect(source).toContain("assertAcademyAdmin(context)");
  });

  it("verifies the destructive confirmation before doing anything", () => {
    const confirmIndex = source.indexOf("assertPermanentDeleteConfirmed(data.confirmation)");
    expect(confirmIndex).toBeGreaterThan(-1);
    expect(confirmIndex).toBeLessThan(source.indexOf("deleteTournamentsCascade"));
  });

  it("removes the tournament with its own dependent data", () => {
    expect(source).toContain("deleteTournamentsCascade(context.supabase, [data.id])");
  });

  it("never touches the global players directory", () => {
    expect(source).not.toContain('from("players")');
    // Enrollment rows reference players with ON DELETE RESTRICT, so players
    // survive their tournament by construction.
    expect(tournamentsSql).toMatch(
      /player_id uuid not null references public\.players\(id\) on delete restrict/i,
    );
  });
});

describe("event deletion", () => {
  const source = deleteEventSource();

  it("requires authentication, admin permission and the typed confirmation", () => {
    expect(source).toContain(".middleware([requireSupabaseAuth])");
    expect(source).toContain("assertAcademyAdmin(context)");
    expect(source).toContain("assertPermanentDeleteConfirmed(data.confirmation)");
  });

  it("scopes every read and delete to the organization", () => {
    expect(source).toContain("getCurrentOrganization(context)");
    expect(source.match(/\.eq\("organization_id", org\.id\)/g)?.length ?? 0).toBeGreaterThanOrEqual(
      2,
    );
  });

  it("deletes only the tournaments actually attached to the event", () => {
    expect(source).toContain("eventTournamentIds(context, data.id, org.id)");
    expect(source).toContain("deleteTournamentsCascade(context.supabase, tournamentIds)");
    expect(eventsFns).toContain('.eq("event_id", eventId)');
  });

  it("deletes the event's own registration data and then the event row", () => {
    const registrationIndex = source.indexOf("deleteEventRegistrationData(context.supabase");
    const eventRowIndex = source.indexOf('from("events")\n      .delete()');
    expect(registrationIndex).toBeGreaterThan(-1);
    expect(eventRowIndex).toBeGreaterThan(registrationIndex);
  });

  it("never deletes global players", () => {
    expect(source).not.toContain('from("players")');
  });
});

describe("registration form deletion", () => {
  const source = deleteFormSource();

  it("requires authentication, admin permission and organization ownership", () => {
    expect(source).toContain(".middleware([requireSupabaseAuth])");
    expect(source).toContain("assertAcademyAdmin(context)");
    expect(source).toContain("getCurrentOrganization(context)");
    expect(source).toContain('.eq("organization_id", org.id)');
  });

  it("verifies the destructive confirmation first", () => {
    const confirmIndex = source.indexOf("assertPermanentDeleteConfirmed(data.confirmation)");
    expect(confirmIndex).toBeGreaterThan(-1);
    expect(confirmIndex).toBeLessThan(source.indexOf("deleteRegistrationsOfForms"));
  });

  it("deletes its submissions and then the form, leaving the parent intact", () => {
    const submissions = source.indexOf("deleteRegistrationsOfForms(context.supabase");
    const form = source.indexOf('from("registration_forms")\n      .delete()');
    expect(submissions).toBeGreaterThan(-1);
    expect(form).toBeGreaterThan(submissions);
    expect(source).not.toContain('from("tournaments").delete()');
    expect(source).not.toContain('from("events").delete()');
  });
});
