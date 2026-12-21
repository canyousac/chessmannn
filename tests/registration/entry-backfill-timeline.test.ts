import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gatewayTimelineLabel } from "@/lib/payment/organizerWording";
import { buildPaymentTimeline } from "@/lib/payment/verification";
import { buildLifecycle } from "@/components/registration/inbox/RegistrationLifecycle";
import { resolveEntryPaymentId } from "@/lib/registration/eventEntryView";
import type { RegistrationDetail } from "@/services/registration/registrationInbox.functions";

const backfill = readFileSync(
  "db/backfills/20260887000000_event_entry_approval_backfill.sql",
  "utf8",
);
const code = backfill.replace(/--.*$/gm, "");

describe("one-time entry backfill", () => {
  it("targets approved event parents with pending entries via the existing approval", () => {
    expect(code).toMatch(/p\.status = 'approved'/);
    expect(code).toMatch(/c\.status in \('pending', 'payment_pending'\)/);
    expect(code).toMatch(/perform public\.registration_apply_approval\(entry\.id/);
  });
  it("is idempotent and creates no entries or payments", () => {
    // Approved entries no longer match the pending filter on a second run.
    expect(code).not.toMatch(/insert into/i);
    expect(code).not.toMatch(/registration_payments/);
    expect(code).not.toMatch(/\bdelete\b/i);
  });
  it("is not placed in the migrations folder (never auto-applied)", () => {
    expect(() =>
      readFileSync("db/migrations/20260887000000_event_entry_approval_backfill.sql"),
    ).toThrow();
  });
});

describe("PayU payment timeline (REG-000089 real timestamps, UTC)", () => {
  const events = [
    {
      id: "3",
      event_type: "gateway_webhook",
      from_status: "submitted",
      to_status: "approved",
      actor_name: null,
      note: null,
      created_at: "2026-09-30T05:30:18.442215+00:00",
    },
    {
      id: "2",
      event_type: "gateway_order_created",
      from_status: null,
      to_status: null,
      actor_name: null,
      note: null,
      created_at: "2026-09-30T05:29:41.364954+00:00",
    },
    {
      id: "1",
      event_type: "gateway_intent",
      from_status: null,
      to_status: null,
      actor_name: null,
      note: null,
      created_at: "2026-09-30T05:29:38.96616+00:00",
    },
  ];
  it("orders by real event time, all after the 05:29:37 UTC submission", () => {
    const items = buildPaymentTimeline(events as never);
    expect(items.map((i) => i.eventType)).toEqual([
      "gateway_intent",
      "gateway_order_created",
      "gateway_webhook",
    ]);
    for (const i of items)
      expect(Date.parse(i.at)).toBeGreaterThan(Date.parse("2026-09-30T05:29:37.72761+00:00"));
  });
  it("names PayU instead of Cashfree; Cashfree wording unchanged", () => {
    expect(gatewayTimelineLabel({ eventType: "gateway_intent", provider: "payu" })).toBe(
      "PayU order created",
    );
    expect(gatewayTimelineLabel({ eventType: "gateway_order_created", provider: "payu" })).toBe(
      "PayU checkout opened",
    );
    expect(gatewayTimelineLabel({ eventType: "gateway_intent", provider: "cashfree" })).toBe(
      "Cashfree order created",
    );
    expect(
      gatewayTimelineLabel({
        eventType: "gateway_webhook",
        toStatus: "approved",
        provider: "payu",
      }),
    ).toBe("Payment confirmed");
  });
  it("converts UTC consistently to one display zone", () => {
    const fmt = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    expect(fmt("2026-09-30T05:29:37.72761+00:00")).toMatch(/10:59:37/);
    expect(fmt("2026-09-30T05:30:18.442215+00:00")).toMatch(/11:00:18/);
  });
});

describe("tournament entry lifecycle", () => {
  const detail = (parent: boolean) =>
    ({
      registration: {
        status: "approved",
        payment_status: null,
        submitted_at: "2026-09-30T05:29:37Z",
        registration_number: "BLZ-0001",
        player_id: "p",
        tournament_player_id: "tp",
        reviewed_at: null,
        payment_id: null,
      },
      timeline: [],
      parent: parent
        ? { id: "P", registration_number: "REG-000089", status: "approved", payment_id: "pay" }
        : null,
    }) as unknown as RegistrationDetail;

  it("shows no own payment steps and completes after sync", () => {
    const steps = buildLifecycle(detail(true));
    expect(steps.map((s) => s.key)).toEqual([
      "submitted",
      "registration_approved",
      "registration_number",
      "player",
      "enrollment",
    ]);
    expect(steps.every((s) => s.state === "done")).toBe(true);
  });
  it("standalone registrations keep payment steps", () => {
    expect(buildLifecycle(detail(false)).some((s) => s.key === "payment_approved")).toBe(true);
  });
  it("refund resolves to the parent payment", () => {
    expect(resolveEntryPaymentId(null, { payment_id: "pay" })).toBe("pay");
  });
});
