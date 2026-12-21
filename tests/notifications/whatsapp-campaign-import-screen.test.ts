// Excel/CSV import -> server-side opt-out screening (CHECK 1, batched).
//
// These tests exercise the batch screen helper directly with an in-memory
// stand-in for the two existing, already-deployed opt-out tables. Nothing here
// touches the webhook, the schema or the sending pipeline.

import { describe, expect, it, vi } from "vitest";

import { normalizeCampaignPhoneNumber } from "@/lib/notifications/whatsapp/phone";
import { screenOptedOutRecipients } from "@/services/notifications/whatsappOptOut.server";

const PHONE_ID = "1217854641413877";
const OPTED_OUT = "916300369592";
const ELIGIBLE_A = "918888273828";
const ELIGIBLE_B = "919876543210";
const ORG_A = "44672ed3-ca4e-4678-a37b-f6c6c92382c6";
const ORG_B = "fcc352a5-351d-4891-ab8f-b22f4f64b029";

interface PrefRow {
  organization_id: string;
  whatsapp_phone_number_id: string;
  contact_phone_number: string;
  consent_status: string;
  opted_out_at: string | null;
}
interface EventRow {
  organization_id: string;
  whatsapp_phone_number_id: string;
  contact_phone_number: string;
  matched_keyword: string;
  created_at: string;
}

/** Minimal PostgREST stand-in that also counts queries (N+1 guard). */
function fakeDb(prefs: PrefRow[], events: EventRow[]) {
  const queries: string[] = [];
  const client = {
    queries,
    from(table: string) {
      queries.push(table);
      const filters: { column: string; value: unknown }[] = [];
      let list: { column: string; values: readonly unknown[] } | null = null;
      const rows = (): Record<string, unknown>[] =>
        (table === "whatsapp_contact_preferences" ? prefs : events).filter((row) => {
          const record = row as unknown as Record<string, unknown>;
          const matches = filters.every((f) => record[f.column] === f.value);
          const inList = list ? list.values.includes(record[list.column]) : true;
          return matches && inList;
        }) as unknown as Record<string, unknown>[];

      const builder = {
        select: () => builder,
        eq(column: string, value: unknown) {
          filters.push({ column, value });
          return builder;
        },
        in(column: string, values: readonly unknown[]) {
          list = { column, values };
          return builder;
        },
        order: () => builder,
        then: (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
          Promise.resolve({ data: rows(), error: null }).then(resolve),
      };
      return builder as never;
    },
  };
  return client;
}

function optOutFixture(organizationId: string, keyword = "STOP") {
  return {
    prefs: [
      {
        organization_id: organizationId,
        whatsapp_phone_number_id: PHONE_ID,
        contact_phone_number: OPTED_OUT,
        consent_status: "OPTED_OUT",
        opted_out_at: "2026-09-01T00:00:00Z",
      },
    ],
    events: [
      {
        organization_id: organizationId,
        whatsapp_phone_number_id: PHONE_ID,
        contact_phone_number: OPTED_OUT,
        matched_keyword: keyword,
        created_at: "2026-09-01T00:00:00Z",
      },
    ],
  };
}

/** The import pipeline as the panel runs it: normalize, de-duplicate, screen. */
async function importList(raw: string[], organizationId: string, fixture = optOutFixture(ORG_A)) {
  const unique: string[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  for (const value of raw) {
    const phone = normalizeCampaignPhoneNumber(value);
    if (!phone) {
      invalid += 1;
      continue;
    }
    if (seen.has(phone)) continue;
    seen.add(phone);
    unique.push(phone);
  }
  const db = fakeDb(fixture.prefs, fixture.events);
  const result = await screenOptedOutRecipients(db as never, organizationId, PHONE_ID, unique);
  return { imported: raw.length, invalid, db, ...result };
}

describe("campaign import opt-out screening", () => {
  it("excludes an opted-out number and keeps the rest", async () => {
    const result = await importList([OPTED_OUT, ELIGIBLE_A, ELIGIBLE_B], ORG_A);
    expect(result.imported).toBe(3);
    expect(result.eligible).toEqual([ELIGIBLE_A, ELIGIBLE_B]);
    expect(result.excluded).toEqual([{ phone: OPTED_OUT, matchedKeyword: "STOP" }]);
  });

  it("reports zero eligible when every number opted out", async () => {
    const result = await importList([OPTED_OUT, "+91 63003 69592"], ORG_A);
    expect(result.eligible).toEqual([]);
    expect(result.excluded).toHaveLength(1);
  });

  it("counts a repeated opted-out number once", async () => {
    const result = await importList([OPTED_OUT, OPTED_OUT, OPTED_OUT], ORG_A);
    expect(result.imported).toBe(3);
    expect(result.eligible).toEqual([]);
    expect(result.excluded).toEqual([{ phone: OPTED_OUT, matchedKeyword: "STOP" }]);
  });

  it("does not suppress the number for another organization", async () => {
    const result = await importList([OPTED_OUT, ELIGIBLE_A], ORG_B);
    expect(result.excluded).toEqual([]);
    expect(result.eligible).toEqual([OPTED_OUT, ELIGIBLE_A]);
  });

  it("matches despite different formatting in the uploaded file", async () => {
    for (const raw of ["6300369592", "+91 6300369592", "91-6300369592", "0091 6300369592"]) {
      const result = await importList([raw, ELIGIBLE_A], ORG_A);
      expect(result.excluded.map((entry) => entry.phone)).toEqual([OPTED_OUT]);
    }
  });

  it("uses the recorded keyword for the reason", async () => {
    const result = await importList([OPTED_OUT], ORG_A, optOutFixture(ORG_A, "UNSUBSCRIBE"));
    expect(result.excluded[0]?.matchedKeyword).toBe("UNSUBSCRIBE");
  });

  it("keeps an ordinary recipient eligible and avoids one query per number", async () => {
    const result = await importList([ELIGIBLE_A, ELIGIBLE_B], ORG_A);
    expect(result.eligible).toEqual([ELIGIBLE_A, ELIGIBLE_B]);
    // One preferences query for the whole list; no opt-out event lookup needed.
    expect(result.db.queries).toEqual(["whatsapp_contact_preferences"]);
  });

  it("does not block the campaign when the lookup itself fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      from: () => ({
        select: () => {
          const builder = {
            eq: () => builder,
            in: () => builder,
            order: () => builder,
            then: (resolve: (value: { data: null; error: { message: string } }) => unknown) =>
              Promise.resolve({ data: null, error: { message: "down" } }).then(resolve),
          };
          return builder;
        },
      }),
    };
    const result = await screenOptedOutRecipients(broken as never, ORG_A, PHONE_ID, [OPTED_OUT]);
    // The mandatory pre-send gate remains the authoritative suppression check.
    expect(result.eligible).toEqual([OPTED_OUT]);
    expect(result.excluded).toEqual([]);
  });
});
