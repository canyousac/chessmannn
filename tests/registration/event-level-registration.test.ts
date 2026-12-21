// Phase 3 — the event-level registration migration.
//
// Guards the invariants that make this NOT a parallel registration system:
// an event submission must fan out into ordinary tournament-scoped
// `registrations` rows, so numbering, review, enrolment and payment keep
// working through the existing code paths.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const SQL = readFileSync(
  join(process.cwd(), "db/migrations/20260836000000_event_level_registration.sql"),
  "utf8",
);

/** Executable statements only: the Down section lives in comments. */
const EXEC = SQL.replace(/^\s*--.*$/gm, "");

describe("event-level registration migration", () => {
  it("is additive: only one new nullable column on registrations", () => {
    expect(SQL).toContain("add column if not exists parent_registration_id uuid");
    expect(EXEC).not.toMatch(/alter table public\.registrations\s+drop column/);
    expect(EXEC).not.toMatch(/create table public\.registration_tournament_entries/);
    expect(EXEC).not.toMatch(/drop function/);
  });

  it("keeps a child row tournament-scoped and never self-referencing", () => {
    expect(SQL).toContain("registrations_parent_is_tournament_scoped");
    expect(SQL).toContain("check (parent_registration_id is null or tournament_id is not null)");
    expect(SQL).toContain("registrations_parent_not_self");
  });

  it("prevents two entries into the same tournament from one submission", () => {
    expect(SQL).toContain("registrations_parent_tournament_unique");
    expect(SQL).toMatch(
      /unique index if not exists registrations_parent_tournament_unique[\s\S]*?tournament_id/,
    );
  });

  it("exposes exactly three anonymous functions, each SECURITY DEFINER", () => {
    for (const fn of [
      "public.public_event_registration_form",
      "public.public_submit_event_registration",
      "public.public_event_registration_status",
    ]) {
      expect(SQL).toContain(`create or replace function ${fn}`);
    }
    const definers = SQL.match(/security definer/g) ?? [];
    expect(definers).toHaveLength(3);
    for (const definer of SQL.match(/create or replace function[\s\S]*?as \$\$/g) ?? []) {
      expect(definer).toContain("set search_path = public");
    }
  });

  it("revokes from public before granting execute to anon", () => {
    const revokes = SQL.match(/revoke all on function/g) ?? [];
    const grants = SQL.match(/grant execute on function/g) ?? [];
    expect(revokes).toHaveLength(3);
    expect(grants).toHaveLength(3);
    expect(SQL).not.toMatch(/grant .*on table public\.registrations to anon/);
  });

  it("resolves per-tournament status from live counts, not from the client", () => {
    expect(SQL).toContain(
      "count(*) filter (\n        where r.status in ('pending', 'payment_pending', 'approved', 'checked_in')\n      )",
    );
    expect(SQL).toContain("if tf.capacity is null or consumed < tf.capacity then");
    expect(SQL).toContain("child_status := 'waitlisted'");
    expect(SQL).toContain("raise exception 'REGISTRATION_TOURNAMENT_FULL'");
  });

  it("writes the parent as event-scoped and each child as tournament-scoped", () => {
    expect(SQL).toContain("f.organization_id, f.id, f.version, null, ev.id,");
    expect(SQL).toContain("tf.organization_id, tf.id, tf.version, tid, ev.id,");
    expect(SQL).toContain("parent.id, child_status, 'public'");
  });

  it("rejects a tournament that does not belong to the event", () => {
    expect(SQL).toContain("t.event_id is distinct from ev.id");
    expect(SQL).toContain("raise exception 'REGISTRATION_TOURNAMENT_INELIGIBLE'");
  });

  it("audits both the event submission and every entry", () => {
    const auditWrites = SQL.match(/insert into public\.registration_events/g) ?? [];
    expect(auditWrites.length).toBeGreaterThanOrEqual(3);
    expect(SQL).toContain("'scope', 'event'");
    expect(SQL).toContain("'scope', 'event_entry'");
  });

  it("never assigns a registration number at submission time", () => {
    expect(SQL).not.toContain("registration_allocate_number");
    expect(SQL).not.toMatch(/insert into public\.registrations[\s\S]{0,600}registration_number/);
  });

  it("documents a reversible down section", () => {
    expect(SQL).toContain("-- Down:");
    expect(SQL).toContain(
      "-- alter table public.registrations drop column if exists parent_registration_id;",
    );
  });
});

describe("event-form tournament eligibility regression", () => {
  const FIX = readFileSync(
    join(process.cwd(), "db/migrations/20260864000000_event_form_tournament_eligibility.sql"),
    "utf8",
  );

  it("lists event tournaments without requiring separate tournament forms or lifecycle states", () => {
    expect(FIX).toContain("from public.tournaments t");
    expect(FIX).toContain("cross join form");
    expect(FIX).not.toMatch(/join public\.registration_forms tf/);
    expect(FIX).not.toMatch(/t\.status not in \('finished', 'archived'\)/);
  });

  it("uses the event form for each linked tournament entry", () => {
    expect(FIX).toContain("f.organization_id, f.id, f.version, tid, ev.id,");
    expect(FIX).toContain("parent.id, child_status, 'public'");
    expect(FIX).not.toContain("tf.organization_id, tf.id, tf.version");
  });

  it("enforces the stored allow-list and selection count on the server", () => {
    expect(FIX).toContain("f.tournament_selection -> 'tournamentIds'");
    expect(FIX).toContain("f.tournament_selection ->> 'maxSelections'");
    expect(FIX).toContain("not (tid = any(configured))");
  });
});
