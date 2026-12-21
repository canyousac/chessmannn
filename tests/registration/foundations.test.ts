import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CAPACITY_CONSUMING_STATUSES } from "@/services/registration/registration.types";

const forms = readFileSync("db/migrations/20260803000100_registration_forms.sql", "utf8");
const registrations = readFileSync("db/migrations/20260803000200_registrations.sql", "utf8");

describe("Phase 2.1 registration foundations (ADR-0027)", () => {
  it("grants and enables RLS on every new table", () => {
    for (const table of ["registration_forms", "registration_form_fields"]) {
      expect(forms).toContain(
        `grant select, insert, update, delete on public.${table} to authenticated`,
      );
      expect(forms).toContain(`grant all on public.${table} to service_role`);
      expect(forms).toContain(`alter table public.${table} enable row level security`);
    }
    for (const table of ["registrations", "registration_events"]) {
      expect(registrations).toContain(`grant all on public.${table} to service_role`);
      expect(registrations).toContain(`alter table public.${table} enable row level security`);
    }
    expect(registrations).toContain("grant select on public.registration_events to authenticated");
  });

  it("never grants anon access to the PII-carrying registrations table", () => {
    expect(registrations).not.toMatch(/grant[^;]*on public\.registrations to anon/);
    expect(registrations).not.toMatch(/grant[^;]*on public\.registration_events to anon/);
  });

  it("exposes published form definitions to anon only", () => {
    expect(forms).toContain("grant select on public.registration_forms to anon");
    expect(forms).toContain("using (status = 'published')");
  });

  it("reserves future-phase enum values so later phases need no enum migration", () => {
    expect(registrations).toContain("'payment_pending'");
    expect(registrations).toContain("'checked_in'");
    expect(forms).toContain("'on_payment'");
    expect(forms).toContain("'file'");
    expect(forms).toContain("'section_header'");
  });

  it("reserves registration_number as nullable with a scoped partial unique index", () => {
    expect(registrations).toContain("registration_number text");
    expect(registrations).not.toMatch(/registration_number text not null/);
    expect(registrations).toContain("registrations_form_number_unique");
    expect(registrations).toContain("where registration_number is not null");
  });

  it("stores no derived aggregates (ADR-0003)", () => {
    expect(registrations).not.toContain("waitlist_position");
    expect(registrations).not.toContain("registration_count");
    expect(registrations).toContain("sequence bigint generated always as identity");
  });

  it("keeps pending and approved as capacity consumers", () => {
    expect(CAPACITY_CONSUMING_STATUSES).toContain("pending");
    expect(CAPACITY_CONSUMING_STATUSES).toContain("approved");
    expect(CAPACITY_CONSUMING_STATUSES).not.toContain("waitlisted");
    expect(CAPACITY_CONSUMING_STATUSES).not.toContain("rejected");
    expect(CAPACITY_CONSUMING_STATUSES).not.toContain("cancelled");
    expect(CAPACITY_CONSUMING_STATUSES).not.toContain("withdrawn");
  });

  it("is additive: the only existing table touched gains a nullable column", () => {
    expect(forms).toContain(
      "alter table public.tournaments\n  add column registration_form_id uuid",
    );
    expect(forms).not.toMatch(/alter table public\.tournaments[\s\S]{0,120}not null/);
    // Destructive statements exist only inside the commented `-- Down:` section.
    const executable = forms
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(executable).not.toMatch(/drop (table|column|policy)/i);
  });

  it("documents a reversible down path in both migrations", () => {
    expect(forms).toContain("-- Down:");
    expect(registrations).toContain("-- Down:");
  });
});
