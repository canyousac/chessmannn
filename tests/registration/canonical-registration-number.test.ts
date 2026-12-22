// Regression — one canonical public registration number across every surface.
//
// Example record: internal UUID 7c1e…, event-level parent row with a legacy
// generic REG-000590, tournament entry row holding the canonical OPE-0001.
// Confirmation, tournament pass, status page, WhatsApp and in-app must all
// resolve the stored OPE-0001; nothing may derive or re-generate a number.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import {
  InMemoryDeliveryLog,
  createNotificationService,
  publishRegistrationConfirmed,
  publishNotificationSafely,
  registrantRecipient,
} from "@/lib/notifications";
import { resolveInAppContent } from "@/lib/notifications/inApp/presentation";
import {
  templateNameForEvent,
  templateParametersFor,
  WHATSAPP_V2_TEMPLATE_NAMES,
} from "@/lib/notifications/whatsapp/templates";
import { resolveCanonicalRegistrationNumber } from "@/lib/registration/numbering";
import { resolveStatusTimeline } from "@/lib/registration/statusTimeline";
import { resolveRegistrationNotificationContext } from "@/services/registration/notificationContext.server";

const INTERNAL_ID = "7c1e6f0a-5b2d-4f7e-9a11-000000000590";
const TOURNAMENT_ID = "a1111111-1111-4111-8111-111111111111";
const ORGANIZATION_ID = "b2222222-2222-4222-8222-222222222222";

interface RawRow {
  id: string;
  organization_id: string;
  tournament_id: string | null;
  form_id: string | null;
  registration_number: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  public_token: string | null;
  name?: string | null;
}

/** Minimal PostgREST-shaped stub: maybeSingle() for lookups, awaitable lists. */
function stubSupabase(tables: Record<string, { maybe?: RawRow | null; list?: RawRow[] }>) {
  return {
    from(table: string) {
      const entry = tables[table] ?? {};
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        not: () => builder,
        order: () => builder,
        maybeSingle: () => Promise.resolve({ data: entry.maybe ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({ data: entry.list ?? [], error: null }).then(resolve, reject),
      };
      return builder;
    },
  } as unknown as SupabaseClient;
}

const eventParentRow: RawRow = {
  id: INTERNAL_ID,
  organization_id: ORGANIZATION_ID,
  tournament_id: null,
  form_id: null,
  registration_number: "REG-000590",
  full_name: "Anjali Kumar",
  email: "anjali@example.com",
  phone: "+919876543210",
  public_token: "tok_event_parent_000000000000590",
};

const tournamentEntryRow: RawRow = {
  id: "c3333333-3333-4333-8333-333333333333",
  organization_id: ORGANIZATION_ID,
  tournament_id: TOURNAMENT_ID,
  form_id: null,
  registration_number: "OPE-0001",
  full_name: "Anjali Kumar",
  email: "anjali@example.com",
  phone: "+919876543210",
  public_token: "tok_entry_0000000000000000000001",
};

describe("canonical registration number resolution", () => {
  it("keeps the internal UUID distinct from the public number", () => {
    expect(INTERNAL_ID).toMatch(/^[0-9a-f-]{36}$/);
    expect(tournamentEntryRow.registration_number).toBe("OPE-0001");
    expect(tournamentEntryRow.registration_number).not.toBe(tournamentEntryRow.id);
    expect(tournamentEntryRow.registration_number).not.toBe(INTERNAL_ID);
  });

  it("uses the tournament entry's stored OPE-0001 for an event-level parent", () => {
    expect(
      resolveCanonicalRegistrationNumber({
        registration: { tournament_id: null, registration_number: "REG-000590" },
        entries: [{ registration_number: "OPE-0001" }],
      }),
    ).toBe("OPE-0001");
  });

  it("reads the stored number of a tournament-scoped registration as-is", () => {
    expect(
      resolveCanonicalRegistrationNumber({
        registration: { tournament_id: TOURNAMENT_ID, registration_number: "OPE-0001" },
      }),
    ).toBe("OPE-0001");
  });

  it("keeps another tournament's own prefix and sequence", () => {
    expect(
      resolveCanonicalRegistrationNumber({
        registration: { tournament_id: null, registration_number: "REG-000591" },
        entries: [{ registration_number: "UND-0001" }],
      }),
    ).toBe("UND-0001");
    expect(
      resolveCanonicalRegistrationNumber({
        registration: { tournament_id: null, registration_number: "REG-000592" },
        entries: [{ registration_number: "HUN-0012" }],
      }),
    ).toBe("HUN-0012");
  });

  it("never rewrites historical records: valid stored numbers stay untouched", () => {
    expect(
      resolveCanonicalRegistrationNumber({
        registration: { tournament_id: TOURNAMENT_ID, registration_number: "U12-0007" },
      }),
    ).toBe("U12-0007");
    // Event-only registration (no tournament choice) keeps its own stored number.
    expect(
      resolveCanonicalRegistrationNumber({
        registration: { tournament_id: null, registration_number: "REG-000089" },
        entries: [],
      }),
    ).toBe("REG-000089");
  });

  it("does not report a number before one has been issued", () => {
    expect(
      resolveCanonicalRegistrationNumber({
        registration: { tournament_id: null, registration_number: null },
        entries: [{ registration_number: null }],
      }),
    ).toBeNull();
  });
});

describe("status timeline and pass show the canonical number", () => {
  it("renders OPE-0001 in the registration-number step", () => {
    const steps = resolveStatusTimeline({
      status: "approved",
      approvalMode: "manual",
      paymentRequired: false,
      paymentStatus: null,
      paymentMethod: null,
      registrationNumber: "OPE-0001",
      submittedAtLabel: "12 Mar 2026, 10:00",
      entryNoun: "tournament",
    });
    const number = steps.find((step) => step.key === "number");
    expect(number?.state).toBe("done");
    expect(number?.sub).toBe("OPE-0001");
  });
});

describe("notification context reads the canonical registration number", () => {
  function contextFor(row: RawRow, entries: RawRow[]) {
    const supabase = stubSupabase({
      registrations: { maybe: row, list: entries },
      organizations: { maybe: { ...row, name: "Open Chess Academy" } },
    });
    return resolveRegistrationNotificationContext(supabase, row.id);
  }

  it("resolves OPE-0001 for an event parent that still stores REG-000590", async () => {
    const context = await contextFor(eventParentRow, [
      { ...tournamentEntryRow, registration_number: "OPE-0001" },
    ]);
    expect(context?.registrationId).toBe(INTERNAL_ID);
    expect(context?.registrationNumber).toBe("OPE-0001");
  });

  it("keeps the tournament entry's own number without querying entries", async () => {
    const context = await contextFor(tournamentEntryRow, []);
    expect(context?.registrationNumber).toBe("OPE-0001");
  });

  it("does not substitute a generic REG number when the entry is unnumbered yet", async () => {
    const context = await contextFor({ ...eventParentRow, registration_number: null }, [
      { ...tournamentEntryRow, registration_number: null },
    ]);
    expect(context?.registrationNumber).toBeNull();
  });
});

describe("WhatsApp, in-app and retries all carry OPE-0001", () => {
  async function publishConfirmed(confirmedBy: "organizer" | "system") {
    const supabase = stubSupabase({
      registrations: { maybe: eventParentRow, list: [tournamentEntryRow] },
      organizations: { maybe: { ...eventParentRow, name: "Open Chess Academy" } },
    });
    const context = await resolveRegistrationNotificationContext(supabase, INTERNAL_ID);
    expect(context).not.toBeNull();

    const log = new InMemoryDeliveryLog();
    const service = createNotificationService({ log });
    const event = {
      organizationId: context!.organizationId,
      organizationName: context!.organizationName,
      tournamentId: context!.tournamentId,
      tournamentName: context!.tournamentName,
      registrationId: context!.registrationId,
      registrationNumber: context!.registrationNumber,
      confirmedAt: "2026-08-06T11:00:00.000Z",
      fullName: context!.fullName,
      email: context!.email,
      phone: context!.phone,
      trackingUrl: context!.trackingUrl,
      eventDate: context!.eventDate,
      eventTime: context!.eventTime,
      venue: context!.venue,
      socialPreviewImageUrl: context!.socialPreviewImageUrl,
      confirmedBy,
    };
    const options = { service };
    return { log, options, event };
  }

  it("fills the WhatsApp registration_confirmed variables with OPE-0001", async () => {
    const { log, options, event } = await publishConfirmed("system");
    await publishRegistrationConfirmed(event, options);

    const payload = log.events[0]!.payload as Record<string, unknown>;
    expect(payload["registration_number"]).toBe("OPE-0001");

    const template = templateNameForEvent("registration.confirmed")!;
    const parameters = templateParametersFor(template, payload).map((p) => p.text);
    expect(parameters[2]).toBe("OPE-0001");
  });

  it("fills the V2 registration_confirmed_v1 variables with OPE-0001", async () => {
    const { log, options, event } = await publishConfirmed("system");
    await publishRegistrationConfirmed(event, options);
    const payload = log.events[0]!.payload as Record<string, unknown>;
    expect(WHATSAPP_V2_TEMPLATE_NAMES).toContain("registration_confirmed_v1");
    const parameters = templateParametersFor("registration_confirmed_v1", payload).map(
      (p) => p.text,
    );
    expect(parameters[2]).toBe("OPE-0001");
  });

  it("writes OPE-0001 into the in-app notification body and reference", async () => {
    const { log, options, event } = await publishConfirmed("system");
    await publishRegistrationConfirmed(event, options);
    const payload = log.events[0]!.payload as Record<string, unknown>;
    const content = resolveInAppContent({
      name: "registration.confirmed",
      payload,
    } as never);
    expect(content?.body).toContain("OPE-0001");
    expect(content?.body).not.toContain("REG-000590");
    expect(content?.ref).toBe("OPE-0001");
  });

  it("preserves OPE-0001 across retries and resend payloads", async () => {
    const { log, options, event } = await publishConfirmed("system");
    await publishRegistrationConfirmed(event, options);

    // Duplicate confirmation (retry of the same fact) is a no-op.
    const duplicate = await publishRegistrationConfirmed(event, options);
    expect(duplicate?.duplicate).toBe(true);
    expect(log.events).toHaveLength(1);

    // An organizer resend replays the stored payload under a fresh key.
    const stored = log.events[0]!.payload as Record<string, unknown>;
    await publishNotificationSafely(
      {
        name: "registration.confirmed",
        scope: { organizationId: ORGANIZATION_ID, tournamentId: null },
        recipients: [
          registrantRecipient({
            registrationId: INTERNAL_ID,
            fullName: event.fullName,
            email: event.email,
            phone: event.phone,
          }),
        ],
        idempotencyKey: "resend:root-event:2026-08-06T12:00:00.000Z",
        payload: { ...stored, resent_from_event_id: "root-event" },
      },
      options,
    );
    const resent = log.events[1]!.payload as Record<string, unknown>;
    expect(resent["registration_number"]).toBe("OPE-0001");
    const parameters = templateParametersFor(
      templateNameForEvent("registration.confirmed")!,
      resent,
    ).map((p) => p.text);
    expect(parameters[2]).toBe("OPE-0001");
  });
});

describe("canonical-number migration", () => {
  const SQL = readFileSync(
    join(
      process.cwd(),
      "db/migrations/20261222000000_canonical_registration_number_resolution.sql",
    ),
    "utf8",
  );
  const EXEC = SQL.replace(/^\s*--.*$/gm, "");

  it("defines one canonical resolver reading the stored entry number", () => {
    expect(EXEC).toContain("create or replace function public.registration_canonical_number");
    expect(EXEC).toContain("c.parent_registration_id = own.id");
    expect(EXEC).toContain("c.registration_number is not null");
    expect(EXEC).toContain("order by c.sequence asc");
  });

  it("stops generating a generic REG- number for event parents with entries", () => {
    const allocator = EXEC.slice(
      EXEC.indexOf("create or replace function public.registration_allocate_number"),
      EXEC.indexOf("create or replace function public.registration_apply_approval"),
    );
    // Entries exist but are unnumbered → leave the parent unnumbered.
    expect(allocator).toContain("return null;");
    // The legacy formatter runs only after the "no entries at all" guard.
    const guardIndex = allocator.indexOf("if exists (");
    const legacyIndex = allocator.indexOf("public.registration_confirmation_number(r.sequence)");
    expect(guardIndex).toBeGreaterThan(-1);
    expect(legacyIndex).toBeGreaterThan(guardIndex);
  });

  it("returns the canonical number from confirmation and exposes it on status paths", () => {
    expect(EXEC).toContain("number_assigned := public.registration_canonical_number(r.id);");
    expect(EXEC).toContain("'registration_number', public.registration_canonical_number(r.id)");
    expect(EXEC).toContain("public.registration_canonical_number(p.id)");
  });

  it("does not rewrite stored registration numbers or other records", () => {
    expect(EXEC).not.toMatch(
      /update\s+public\.registrations\s+set\s+registration_number\s*=\s*public\.registration_confirmation_number/,
    );
    expect(EXEC).not.toMatch(/update\s+public\.registration_payments/);
    expect(EXEC).not.toMatch(/update\s+public\.notification_events/);
    // Schema and stored history stay untouched: the migration only replaces
    // functions (no table DDL, no backfill loop over existing registrations).
    expect(EXEC).not.toMatch(/alter table/i);
    expect(EXEC).not.toMatch(/\bdo\s+\$\$/i);
    expect(EXEC).not.toMatch(/delete from/i);
  });
});
