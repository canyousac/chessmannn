// WhatsApp opt-out / suppression — pure unit tests. No network, no Supabase.

import { describe, expect, it, vi } from "vitest";

import {
  detectOptOuts,
  matchOptOutKeyword,
  parseWhatsAppInboundMessages,
} from "@/lib/notifications/whatsapp/optOut";
import { parseWhatsAppStatusUpdates } from "@/lib/notifications/whatsapp/webhook";
import {
  filterOptedOutRecipients,
  isWhatsAppContactOptedOut,
  recordWhatsAppOptOuts,
} from "@/services/notifications/whatsappOptOut.server";

const PHONE_NUMBER_ID = "123456789";
const CONTACT = "919391993975";

function inboundBody(text: string, type = "text"): unknown {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "waba-1",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "917801093919", phone_number_id: PHONE_NUMBER_ID },
              messages: [
                {
                  from: CONTACT,
                  id: "wamid.inbound",
                  type,
                  ...(type === "text" ? { text: { body: text } } : {}),
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

/** Minimal in-memory stand-in for the two SECURITY DEFINER RPCs. */
function fakeClient() {
  const preferences = new Map<string, { status: string; optedOutAt: string }>();
  const audit: { keyword: string; contact: string; org: string | null }[] = [];
  // Organization attribution, as the RPC resolves it from prior deliveries.
  let orgs: (string | null)[] = [null];

  const client = {
    setOrganizations(next: (string | null)[]) {
      orgs = next;
    },
    preferences,
    audit,
    rpc(fn: string, params: Record<string, unknown>) {
      if (fn === "whatsapp_record_opt_out") {
        for (const org of orgs) {
          const key = `${org ?? "-"}|${params["_phone_number_id"]}|${params["_contact_phone_number"]}`;
          const existing = preferences.get(key);
          preferences.set(key, {
            status: "OPTED_OUT",
            optedOutAt: existing?.optedOutAt ?? new Date().toISOString(),
          });
          audit.push({
            keyword: String(params["_matched_keyword"]),
            contact: String(params["_contact_phone_number"]),
            org,
          });
        }
        return Promise.resolve({ data: { organizations: orgs.length }, error: null });
      }
      if (fn === "whatsapp_contact_opted_out") {
        const org = params["_organization_id"] as string;
        // Strictly org-scoped: an unattributed opt-out never suppresses a tenant.
        const scoped = `${org}|${params["_phone_number_id"]}|${params["_contact_phone_number"]}`;
        const hit = preferences.get(scoped)?.status === "OPTED_OUT";
        return Promise.resolve({ data: hit, error: null });
      }
      return Promise.resolve({ data: null, error: { message: `unknown rpc ${fn}` } });
    },
  };
  return client;
}

describe("opt-out keyword matching", () => {
  it.each(["STOP", "stop", "  Stop  ", "UNSUBSCRIBE", "CANCEL", "REMOVE"])(
    "%s is an opt-out",
    (text) => {
      expect(matchOptOutKeyword(text)).not.toBeNull();
    },
  );

  it("does not treat a normal sentence as an opt-out", () => {
    expect(matchOptOutKeyword("please stop sending me these")).toBeNull();
    expect(matchOptOutKeyword("Can I cancel my registration?")).toBeNull();
    expect(matchOptOutKeyword("Thanks!")).toBeNull();
  });
});

describe("inbound webhook parsing", () => {
  it("extracts the business number, sender and text", () => {
    const [message] = parseWhatsAppInboundMessages(inboundBody("STOP"));
    expect(message).toMatchObject({
      phoneNumberId: PHONE_NUMBER_ID,
      from: CONTACT,
      type: "text",
      text: "STOP",
    });
  });

  it("ignores non-text messages and status callbacks", () => {
    expect(detectOptOuts(parseWhatsAppInboundMessages(inboundBody("", "image")))).toEqual([]);
    const statusBody = {
      entry: [
        { changes: [{ field: "messages", value: { statuses: [{ id: "w", status: "sent" }] } }] },
      ],
    };
    expect(parseWhatsAppInboundMessages(statusBody)).toEqual([]);
    // The existing SENT/DELIVERED/READ status flow is untouched by this change.
    expect(parseWhatsAppStatusUpdates(statusBody)).toHaveLength(1);
    expect(parseWhatsAppStatusUpdates(inboundBody("STOP"))).toEqual([]);
  });
});

describe("recording opt-outs", () => {
  it("records OPTED_OUT plus one audit event", async () => {
    const client = fakeClient();
    vi.spyOn(console, "info").mockImplementation(() => {});
    const result = await recordWhatsAppOptOuts(
      client,
      detectOptOuts(parseWhatsAppInboundMessages(inboundBody("STOP"))),
    );
    expect(result).toEqual({ detected: 1, recorded: 1, failures: 0 });
    expect(client.preferences.size).toBe(1);
    expect(client.audit).toHaveLength(1);
  });

  it("is idempotent for repeated STOP and creates no duplicate preference row", async () => {
    const client = fakeClient();
    const detected = detectOptOuts(parseWhatsAppInboundMessages(inboundBody("stop")));
    await recordWhatsAppOptOuts(client, detected);
    const first = [...client.preferences.values()][0]?.optedOutAt;
    await recordWhatsAppOptOuts(client, detected);
    await recordWhatsAppOptOuts(client, detected);
    expect(client.preferences.size).toBe(1);
    expect([...client.preferences.values()][0]).toMatchObject({
      status: "OPTED_OUT",
      optedOutAt: first,
    });
    expect(client.audit).toHaveLength(3);
  });

  it("keeps the same phone separate per organization", async () => {
    const client = fakeClient();
    client.setOrganizations(["org-a"]);
    await recordWhatsAppOptOuts(
      client,
      detectOptOuts(parseWhatsAppInboundMessages(inboundBody("STOP"))),
    );
    expect(await isWhatsAppContactOptedOut(client, "org-a", PHONE_NUMBER_ID, CONTACT)).toBe(true);
    expect(await isWhatsAppContactOptedOut(client, "org-b", PHONE_NUMBER_ID, CONTACT)).toBe(false);
  });
});

describe("suppression gates", () => {
  it("CHECK 1 — import filter excludes opted-out contacts", async () => {
    const client = fakeClient();
    client.setOrganizations(["org-a"]);
    await recordWhatsAppOptOuts(
      client,
      detectOptOuts(parseWhatsAppInboundMessages(inboundBody("REMOVE"))),
    );
    const { eligible, excluded } = await filterOptedOutRecipients(
      client,
      "org-a",
      PHONE_NUMBER_ID,
      [CONTACT, "919000000001"],
    );
    expect(excluded).toEqual([CONTACT]);
    expect(eligible).toEqual(["919000000001"]);
  });

  it("CHECK 2 — STOP after campaign creation suppresses before any API call", async () => {
    const client = fakeClient();
    client.setOrganizations(["org-a"]);
    // Campaign created: recipient eligible.
    expect(await isWhatsAppContactOptedOut(client, "org-a", PHONE_NUMBER_ID, CONTACT)).toBe(false);
    // Recipient sends STOP while the batch is queued.
    await recordWhatsAppOptOuts(
      client,
      detectOptOuts(parseWhatsAppInboundMessages(inboundBody("STOP"))),
    );
    expect(await isWhatsAppContactOptedOut(client, "org-a", PHONE_NUMBER_ID, CONTACT)).toBe(true);
  });

  it("unknown contacts are not opted out and are never auto-opted-in", async () => {
    const client = fakeClient();
    expect(await isWhatsAppContactOptedOut(client, "org-a", PHONE_NUMBER_ID, "919000000009")).toBe(
      false,
    );
    expect(client.preferences.size).toBe(0);
  });
});
