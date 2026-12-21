// Meta WhatsApp V2 templates (registration_confirmed_v1, payment_rejected_v2,
// payment_reupload_requested_v2).
//
// The templates are still "In review" at Meta, so the whole V2 family sits
// behind WHATSAPP_V2_TEMPLATES_ENABLED, which MUST default to false. These
// tests pin both halves of that contract: production still sends V1 today, and
// every V2 path is already correct for the day the flag is flipped.

import { describe, expect, it } from "vitest";

import {
  InMemoryDeliveryLog,
  createNotificationService,
  formatNotificationAmount,
  publishPaymentApproved,
  publishPaymentRejected,
  publishPaymentReuploadRequested,
} from "@/lib/notifications";
import { resolveWhatsAppConfig } from "@/lib/notifications/whatsapp/config";
import {
  buildTemplateMessage,
  resolveTemplateForEvent,
  templateParameterKeys,
  templateUrlButtonKey,
  V2_TEMPLATE_ROLLBACK,
  WHATSAPP_V2_TEMPLATE_NAMES,
} from "@/lib/notifications/whatsapp/templates";

const V2 = { v2TemplatesEnabled: true };

const base = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  organizationName: "Vishal Chess Academy",
  tournamentId: "22222222-2222-4222-8222-222222222222",
  tournamentName: "Summer Rapid Open 2026",
  registrationId: "33333333-3333-4333-8333-333333333333",
  registrationNumber: "SRO-0042",
  paymentId: "44444444-4444-4444-8444-444444444444",
  fullName: "Anjali R",
  email: "anjali@example.com",
  phone: "+919876543210",
  trackingUrl: "https://blitzzing.example/status/tok_abcdefghijklmnop",
};

const recipient = {
  id: base.registrationId,
  kind: "player" as const,
  name: base.fullName,
  addresses: { whatsapp: base.phone },
};

const REQUIRED_ENV = {
  WHATSAPP_APP_ID: "app",
  WHATSAPP_APP_SECRET: "secret",
  WHATSAPP_WABA_ID: "waba",
  WHATSAPP_PHONE_NUMBER_ID: "phone",
  WHATSAPP_ACCESS_TOKEN: "token",
};

async function publish(
  fn: (event: never, options: never) => Promise<unknown>,
  event: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const log = new InMemoryDeliveryLog();
  await fn(event as never, { service: createNotificationService({ log }) } as never);
  return log.events[0]!.payload as Record<string, unknown>;
}

function messageFor(
  eventName: string,
  payload: Record<string, unknown>,
  options: Record<string, unknown> = V2,
) {
  return buildTemplateMessage(
    {
      name: eventName,
      scope: { organizationId: base.organizationId },
      recipients: [recipient],
      payload,
    } as never,
    recipient,
    "en_US",
    null,
    options as never,
  );
}

function bodyTexts(message: ReturnType<typeof buildTemplateMessage>): string[] {
  const body = message!.components.find((component) => component.type === "body");
  return (body?.parameters ?? []).map((parameter) => (parameter as { text: string }).text);
}

describe("WHATSAPP_V2_TEMPLATES_ENABLED flag", () => {
  it("defaults to false so In-review templates are never sent", () => {
    const { config } = resolveWhatsAppConfig(REQUIRED_ENV);
    expect(config!.v2TemplatesEnabled).toBe(false);
    expect(config!.registrationConfirmedV2).toBe(false);
  });

  it("is opt-in and only for explicit truthy values", () => {
    const flagOf = (value: string) =>
      resolveWhatsAppConfig({ ...REQUIRED_ENV, WHATSAPP_V2_TEMPLATES_ENABLED: value }).config!
        .v2TemplatesEnabled;
    expect(flagOf("true")).toBe(true);
    expect(flagOf("1")).toBe(true);
    expect(flagOf("false")).toBe(false);
    expect(flagOf("")).toBe(false);
    expect(flagOf("maybe")).toBe(false);
  });

  it("keeps every event on its V1 template while the flag is off", () => {
    expect(resolveTemplateForEvent("registration.confirmed", null)!.name).toBe(
      "registration_confirmed",
    );
    expect(resolveTemplateForEvent("payment.rejected", null)!.name).toBe("payment_rejected");
    expect(
      resolveTemplateForEvent("payment.rejected", null, {}, { decision_kind: "reupload" })!.name,
    ).toBe("payment_rejected");
    expect(
      resolveTemplateForEvent("payment.approved", null, {}, { registration_confirmed: true })!.name,
    ).toBe("payment_approved");
  });

  it("rolls an unapproved V2 template back to its V1 template", () => {
    for (const template of WHATSAPP_V2_TEMPLATE_NAMES) {
      expect(V2_TEMPLATE_ROLLBACK[template]).toBeTruthy();
    }
    const resolved = resolveTemplateForEvent("payment.rejected", null, {
      v2TemplatesEnabled: true,
      approvedV2Templates: ["registration_confirmed_v1"],
    });
    expect(resolved!.name).toBe("payment_rejected");
  });

  it("still honours WHATSAPP_TEMPLATE_OVERRIDE ahead of V2 selection", () => {
    const resolved = resolveTemplateForEvent("payment.rejected", "hello_world", V2);
    expect(resolved).toEqual({ name: "hello_world", parameterShape: null, overridden: true });
  });
});

describe("approve payment → registration_confirmed_v1", () => {
  it("replaces the confirmation template when V2 is enabled", () => {
    expect(resolveTemplateForEvent("registration.confirmed", null, V2)!.name).toBe(
      "registration_confirmed_v1",
    );
  });

  it("suppresses the separate approval message so the player gets one message", () => {
    expect(
      resolveTemplateForEvent("payment.approved", null, V2, { registration_confirmed: true }),
    ).toBeNull();
    // An approval that did not confirm the registration still notifies.
    expect(
      resolveTemplateForEvent("payment.approved", null, V2, { registration_confirmed: false })!
        .name,
    ).toBe("payment_approved");
  });

  it("publishes the confirmation flag and amount on payment.approved", async () => {
    const payload = await publish(publishPaymentApproved as never, {
      ...base,
      amount: 500,
      currency: "INR",
      verifiedAt: "2026-08-06T11:00:00.000Z",
      registrationConfirmed: true,
    });
    expect(payload["registration_confirmed"]).toBe(true);
    expect(payload["payment_amount"]).toBe("500");
  });
});

describe("reject payment → payment_rejected_v2", () => {
  it("declares amount and organizer note as body variables, button → status page", () => {
    expect(templateParameterKeys("payment_rejected_v2")).toEqual([
      "full_name",
      "tournament_name",
      "payment_amount",
      "rejection_reason",
    ]);
    expect(templateUrlButtonKey("payment_rejected_v2")).toBe("tracking_url");
  });

  it("sends the authoritative amount and the organizer note", async () => {
    const payload = await publish(publishPaymentRejected as never, {
      ...base,
      amount: "500.50",
      currency: "INR",
      reason: "Screenshot shows a different amount.",
      rejectedAt: "2026-08-06T11:00:00.000Z",
    });
    expect(payload["decision_kind"]).toBe("rejected");
    expect(payload["payment_amount"]).toBe("500.50");
    expect(payload["rejection_reason"]).toBe("Screenshot shows a different amount.");

    const message = messageFor("payment.rejected", payload);
    expect(message!.name).toBe("payment_rejected_v2");
    expect(bodyTexts(message)).toEqual([
      "Anjali R",
      "Summer Rapid Open 2026",
      "500.50",
      "Screenshot shows a different amount.",
    ]);
  });

  it("falls back to a default reason rather than sending an empty variable", async () => {
    const payload = await publish(publishPaymentRejected as never, {
      ...base,
      amount: 500,
      reason: null,
      rejectedAt: "2026-08-06T11:00:00.000Z",
    });
    expect(String(payload["rejection_reason"] ?? "")).not.toBe("");
    expect(bodyTexts(messageFor("payment.rejected", payload))).toHaveLength(4);
  });

  it("keeps the V1 rejection body unchanged while the flag is off", async () => {
    const payload = await publish(publishPaymentRejected as never, {
      ...base,
      amount: 500,
      reason: "Screenshot shows a different amount.",
      rejectedAt: "2026-08-06T11:00:00.000Z",
    });
    const message = messageFor("payment.rejected", payload, {});
    expect(message!.name).toBe("payment_rejected");
    expect(bodyTexts(message)).toEqual([
      "Anjali R",
      "Summer Rapid Open 2026",
      "Screenshot shows a different amount.",
      base.trackingUrl,
    ]);
  });
});

describe("request re-upload → payment_reupload_requested_v2", () => {
  it("is a distinct template that links to the registration page", async () => {
    expect(templateParameterKeys("payment_reupload_requested_v2")).toEqual([
      "full_name",
      "tournament_name",
      "payment_amount",
      "reupload_reason",
    ]);
    const payload = await publish(publishPaymentReuploadRequested as never, {
      ...base,
      trackingUrl: "https://blitzzing.example/register/tok_abcdefghijklmnop",
      amount: 500,
      reason: "The screenshot is blurred.",
      rejectedAt: "2026-08-06T11:00:00.000Z",
    });
    expect(payload["decision_kind"]).toBe("reupload");
    expect(payload["reupload_reason"]).toBe("The screenshot is blurred.");
    expect(payload["rejection_reason"] ?? null).toBeNull();

    const message = messageFor("payment.rejected", payload);
    expect(message!.name).toBe("payment_reupload_requested_v2");
    expect(bodyTexts(message)).toEqual([
      "Anjali R",
      "Summer Rapid Open 2026",
      "500",
      "The screenshot is blurred.",
    ]);
    // Meta dynamic URL buttons take only the variable suffix of the template
    // URL; the registration page prefix lives in the approved template itself.
    const button = message!.components.find((component) => component.type === "button");
    expect(JSON.stringify(button)).toContain("tok_abcdefghijklmnop");
  });

  it("never collides with a rejection of the same payment (idempotency keys differ)", async () => {
    const log = new InMemoryDeliveryLog();
    const service = createNotificationService({ log });
    const event = {
      ...base,
      amount: 500,
      reason: "Blurred.",
      rejectedAt: "2026-08-06T11:00:00.000Z",
    };
    await publishPaymentRejected(event as never, { service });
    await publishPaymentReuploadRequested(event as never, { service });
    const keys = log.events.map((entry) => entry.idempotencyKey);
    expect(new Set(keys).size).toBe(2);
  });

  it("re-publishing the same decision is deduplicated", async () => {
    const log = new InMemoryDeliveryLog();
    const service = createNotificationService({ log });
    const event = {
      ...base,
      amount: 500,
      reason: "Blurred.",
      rejectedAt: "2026-08-06T11:00:00.000Z",
    };
    await publishPaymentReuploadRequested(event as never, { service });
    await publishPaymentReuploadRequested(event as never, { service });
    expect(new Set(log.events.map((entry) => entry.idempotencyKey)).size).toBe(1);
  });
});

describe("formatNotificationAmount", () => {
  it("renders the payment amount without inventing a currency symbol", () => {
    expect(formatNotificationAmount(500)).toBe("500");
    expect(formatNotificationAmount("500.5")).toBe("500.50");
    expect(formatNotificationAmount(null)).toBeNull();
    expect(formatNotificationAmount("abc")).toBeNull();
  });
});

// Regression: the approve/registration-confirmed V2 path must resolve to the
// replacement Meta template registration_confirmed_v1 (the retired
// registration_confirmed_v2 must never be selected again).
describe("V2 approve template mapping", () => {
  const v2 = { v2TemplatesEnabled: true };

  it("approve (registration.confirmed) resolves to registration_confirmed_v1", () => {
    expect(resolveTemplateForEvent("registration.confirmed", null, v2)!.name).toBe(
      "registration_confirmed_v1",
    );
  });

  it("reject resolves to payment_rejected_v2", () => {
    expect(resolveTemplateForEvent("payment.rejected", null, v2)!.name).toBe("payment_rejected_v2");
  });

  it("re-upload resolves to payment_reupload_requested_v2", () => {
    expect(
      resolveTemplateForEvent("payment.rejected", null, v2, { decision_kind: "reupload" })!.name,
    ).toBe("payment_reupload_requested_v2");
  });

  it("V2 disabled keeps V1 behaviour", () => {
    expect(resolveTemplateForEvent("registration.confirmed", null)!.name).toBe(
      "registration_confirmed",
    );
    expect(resolveTemplateForEvent("payment.rejected", null)!.name).toBe("payment_rejected");
  });

  it("never resolves the retired registration_confirmed_v2", () => {
    for (const event of ["registration.confirmed", "payment.approved", "payment.rejected"]) {
      expect(resolveTemplateForEvent(event, null, v2)?.name).not.toBe("registration_confirmed_v2");
    }
  });
});

// Regression: V2 mode is a closed rollout — WhatsApp sends ONLY the three
// payment-decision flows. registration.submitted must not reach WhatsApp.
describe("V2 mode restricts WhatsApp to the payment-decision flows", () => {
  it("skips registration.submitted on WhatsApp when V2 is enabled", () => {
    expect(resolveTemplateForEvent("registration.submitted", null, V2)).toBeNull();
    expect(
      messageFor("registration.submitted", {
        full_name: base.fullName,
        tournament_name: base.tournamentName,
        tracking_url: base.trackingUrl,
      }),
    ).toBeNull();
  });

  it("skips every other non-payment WhatsApp event when V2 is enabled", () => {
    for (const event of [
      "tournament.reminder",
      "round.pairings_published",
      "results.published",
      "certificate.ready",
    ]) {
      expect(resolveTemplateForEvent(event, null, V2)).toBeNull();
    }
  });

  it("keeps the three payment-decision flows on their V2 templates", () => {
    expect(resolveTemplateForEvent("registration.confirmed", null, V2)!.name).toBe(
      "registration_confirmed_v1",
    );
    expect(resolveTemplateForEvent("payment.rejected", null, V2)!.name).toBe("payment_rejected_v2");
    expect(
      resolveTemplateForEvent("payment.rejected", null, V2, { decision_kind: "reupload" })!.name,
    ).toBe("payment_reupload_requested_v2");
  });

  it("leaves V1 behaviour untouched while the flag is off", () => {
    expect(resolveTemplateForEvent("registration.submitted", null)!.name).toBe(
      "registration_submitted",
    );
    expect(resolveTemplateForEvent("tournament.reminder", null)!.name).toBe("tournament_reminder");
  });
});
