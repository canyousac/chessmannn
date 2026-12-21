// Phase 5.4 audit — WHATSAPP_TEMPLATE_OVERRIDE behaviour.
//
// The override is a configuration-only switch: while Meta production templates
// are in review, every outgoing message uses the active `hello_world` template.
// The notification event, its payload and every outbox record must stay exactly
// as they are; removing the variable restores production mapping with no code
// change.

import { describe, expect, it } from "vitest";

import {
  NotificationService,
  InMemoryDeliveryLog,
  NotificationChannelRegistry,
  WhatsAppNotificationChannel,
  resolveTemplateForEvent,
  resolveWhatsAppConfig,
  type FetchLike,
} from "@/lib/notifications";

const ENV = {
  WHATSAPP_APP_ID: "app-id",
  WHATSAPP_APP_SECRET: "app-secret",
  WHATSAPP_WABA_ID: "waba-id",
  WHATSAPP_PHONE_NUMBER_ID: "phone-id",
  WHATSAPP_ACCESS_TOKEN: "token",
} as const;

function recorder(response: unknown = { messages: [{ id: "wamid.OVERRIDE" }] }) {
  const calls: { input: string; body: Record<string, unknown> }[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    calls.push({ input, body: JSON.parse(init.body) as Record<string, unknown> });
    return { ok: true, status: 200, json: async () => response };
  };
  return { calls, fetchImpl };
}

function publishSubmitted(channel: WhatsAppNotificationChannel) {
  const channels = new NotificationChannelRegistry();
  channels.register(channel);
  const service = new NotificationService({
    channels,
    log: new InMemoryDeliveryLog(),
    deliveryEnabled: true,
  });

  return service.publish({
    name: "registration.submitted",
    scope: { organizationId: "org-1", tournamentId: "t-1" },
    recipients: [{ id: "r-1", name: "Asha Rao", addresses: { whatsapp: "+91 90000 00001" } }],
    payload: {
      full_name: "Asha Rao",
      tournament_name: "City Open",
      registration_number: "CO-0001",
      tracking_url: "https://blitzzing.example/status/tok_abcdefghijklmnop",
    },
  });
}

describe("template resolution", () => {
  it("uses the production mapping when no override is configured", () => {
    const resolved = resolveTemplateForEvent("registration.submitted", null);
    expect(resolved).toEqual({
      name: "registration_submitted",
      parameterShape: "registration_submitted",
      overridden: false,
    });
  });

  it("routes every event through the override when one is configured", () => {
    for (const event of [
      "registration.submitted",
      "payment.approved",
      "payment.rejected",
      "registration.confirmed",
    ]) {
      expect(resolveTemplateForEvent(event, "hello_world")).toEqual({
        name: "hello_world",
        parameterShape: null,
        overridden: true,
      });
    }
  });

  it("keeps the parameter shape when the override is a known production template", () => {
    expect(resolveTemplateForEvent("payment.approved", "registration_submitted")).toEqual({
      name: "registration_submitted",
      parameterShape: "registration_submitted",
      overridden: true,
    });
  });

  it("treats a blank override as not configured", () => {
    expect(resolveTemplateForEvent("payment.approved", "   ")?.name).toBe("payment_approved");
    expect(resolveTemplateForEvent("unknown.event", "")).toBeNull();
  });
});

describe("configuration", () => {
  it("reads the override, api version and language from the environment", () => {
    const { config } = resolveWhatsAppConfig({
      ...ENV,
      WHATSAPP_API_VERSION: "v23.0",
      WHATSAPP_TEMPLATE_LANGUAGE: "en_US",
      WHATSAPP_TEMPLATE_OVERRIDE: "hello_world",
    });
    expect(config?.apiVersion).toBe("v23.0");
    expect(config?.defaultLanguage).toBe("en_US");
    expect(config?.templateOverride).toBe("hello_world");
  });

  it("defaults to v23.0 / en_US and no override", () => {
    const { config } = resolveWhatsAppConfig({ ...ENV });
    expect(config?.apiVersion).toBe("v23.0");
    expect(config?.defaultLanguage).toBe("en_US");
    expect(config?.templateOverride).toBeNull();
  });
});

describe("end-to-end send with the override active", () => {
  it("sends hello_world with no body parameters while preserving the event", async () => {
    const { calls, fetchImpl } = recorder();
    const channel = new WhatsAppNotificationChannel({
      env: { ...ENV, WHATSAPP_TEMPLATE_OVERRIDE: "hello_world", WHATSAPP_API_VERSION: "v23.0" },
      fetchImpl,
    });

    const result = await publishSubmitted(channel);

    expect(result.eventName).toBe("registration.submitted");
    const whatsapp = result.deliveries.filter((d) => d.channel === "whatsapp");
    expect(whatsapp[0]?.status).toBe("sent");
    expect(whatsapp[0]?.providerMessageId).toBe("wamid.OVERRIDE");

    expect(calls).toHaveLength(1);
    const sent = calls[0]!;
    expect(sent.input).toContain("/v23.0/phone-id/messages");
    const template = sent.body["template"] as {
      name: string;
      components: unknown[];
      language: { code: string };
    };
    expect(template.name).toBe("hello_world");
    expect(template.components).toEqual([]);
    expect(template.language.code).toBe("en_US");
  });

  it("sends the production template with parameters once the override is removed", async () => {
    const { calls, fetchImpl } = recorder();
    const channel = new WhatsAppNotificationChannel({ env: { ...ENV }, fetchImpl });

    await publishSubmitted(channel);

    const template = calls[0]!.body["template"] as {
      name: string;
      components: { parameters: { text: string }[] }[];
    };
    expect(template.name).toBe("registration_submitted");
    expect(template.components[0]?.parameters.map((p) => p.text)).toEqual([
      "Asha Rao",
      "City Open",
      "https://blitzzing.example/status/tok_abcdefghijklmnop",
    ]);
  });
});
