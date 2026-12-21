// Phase 5.4 — WhatsApp provider tests.
//
// Meta is always mocked: no HTTP request leaves the process. The notification
// service, dispatcher, publishers and outbox are used unchanged.

import { describe, expect, it, vi } from "vitest";

import {
  InMemoryDeliveryLog,
  createNotificationService,
  publishRegistrationConfirmed,
} from "@/lib/notifications";
import {
  WHATSAPP_REQUIRED_ENV_VARS,
  WhatsAppCloudClient,
  WhatsAppNotificationChannel,
  buildTemplateMessage,
  normalizeWhatsAppNumber,
  resolveWhatsAppConfig,
  templateNameForEvent,
  templateParametersFor,
  whatsAppMessagesEndpoint,
} from "@/lib/notifications/whatsapp";
import type { FetchLike } from "@/lib/notifications/whatsapp";

const ENV = {
  WHATSAPP_APP_ID: "app-id",
  WHATSAPP_APP_SECRET: "app-secret",
  WHATSAPP_WABA_ID: "waba-id",
  WHATSAPP_PHONE_NUMBER_ID: "phone-id",
  WHATSAPP_ACCESS_TOKEN: "token",
};

const ORG = "11111111-1111-4111-8111-111111111111";
const TOURNAMENT = "22222222-2222-4222-8222-222222222222";
const REGISTRATION = "33333333-3333-4333-8333-333333333333";

function okFetch(messageId = "wamid.OK"): { impl: FetchLike; calls: unknown[] } {
  const calls: unknown[] = [];
  const impl: FetchLike = async (input, init) => {
    calls.push({ input, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: messageId }] }),
    };
  };
  return { impl, calls };
}

function errorFetch(): FetchLike {
  return async () => ({
    ok: false,
    status: 400,
    json: async () => ({
      error: { message: "Template not found", code: 132001, type: "OAuthException" },
    }),
  });
}

describe("provider initialization", () => {
  it("is available with a complete environment", () => {
    const channel = new WhatsAppNotificationChannel({ env: ENV });
    expect(channel.id).toBe("whatsapp");
    expect(channel.available).toBe(true);
    expect(channel.missingConfig).toHaveLength(0);
  });

  it("degrades gracefully when configuration is missing", async () => {
    const channel = new WhatsAppNotificationChannel({ env: {} });
    expect(channel.available).toBe(false);
    expect(channel.missingConfig).toEqual([...WHATSAPP_REQUIRED_ENV_VARS]);

    const result = await channel.send(
      {
        name: "payment.approved",
        payload: {},
        recipients: [],
      } as never,
      { id: REGISTRATION, kind: "player", addresses: { whatsapp: "+919876543210" } },
    );
    expect(result.status).toBe("skipped");
    expect(result.error?.code).toBe("not_configured");
  });

  it("resolves the official Cloud API endpoint", () => {
    const { config } = resolveWhatsAppConfig(ENV);
    expect(whatsAppMessagesEndpoint(config!)).toBe(
      "https://graph.facebook.com/v23.0/phone-id/messages",
    );
  });
});

describe("template mapping and payload conversion", () => {
  it("maps every supported event to a Meta template", () => {
    expect(templateNameForEvent("registration.submitted")).toBe("registration_submitted");
    expect(templateNameForEvent("payment.approved")).toBe("payment_approved");
    expect(templateNameForEvent("payment.rejected")).toBe("payment_rejected");
    expect(templateNameForEvent("registration.confirmed")).toBe("registration_confirmed");
    expect(templateNameForEvent("tournament.reminder")).toBe("tournament_reminder");
    expect(templateNameForEvent("round.pairings_published")).toBe("round_pairings");
    expect(templateNameForEvent("results.published")).toBe("results_published");
    expect(templateNameForEvent("certificate.ready")).toBe("certificate_ready");
    expect(templateNameForEvent("unknown.event")).toBeNull();
  });

  it("converts a payload into ordered positional parameters", () => {
    const params = templateParametersFor("payment_approved", {
      full_name: "Anand V",
      tournament_name: "Blitz Open",
      registration_number: "REG-000032",
      tracking_url: "https://blitzzing.example/status/tok_abcdefghijklmnop",
    });
    expect(params.map((p) => p.text)).toEqual([
      "Anand V",
      "Blitz Open",
      "REG-000032",
      "https://blitzzing.example/status/tok_abcdefghijklmnop",
    ]);
  });

  it("falls back to the recipient name and a placeholder", () => {
    const params = templateParametersFor(
      "registration_confirmed",
      { tournament_name: "Blitz Open" },
      { id: REGISTRATION, kind: "player", name: "Anand V" },
    );
    expect(params.map((p) => p.text)).toEqual(["Anand V", "Blitz Open", "-", "-"]);
  });

  it("builds a template-only message body", () => {
    const message = buildTemplateMessage(
      { name: "payment_rejected" } as never,
      { id: REGISTRATION, kind: "player" },
      "en",
    );
    expect(message).toBeNull();
  });

  it("normalizes phone numbers to digits", () => {
    expect(normalizeWhatsAppNumber("+91 98765-43210")).toBe("919876543210");
    expect(normalizeWhatsAppNumber("123")).toBeNull();
    expect(normalizeWhatsAppNumber(null)).toBeNull();
  });
});

describe("sending through the Meta Cloud API", () => {
  it("posts a template message and captures the provider message id", async () => {
    const { impl, calls } = okFetch("wamid.ABC");
    const client = new WhatsAppCloudClient(resolveWhatsAppConfig(ENV).config!, impl);
    const outcome = await client.sendTemplate("919876543210", {
      name: "payment_approved",
      language: { code: "en" },
      components: [{ type: "body", parameters: [{ type: "text", text: "Anand V" }] }],
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.messageId).toBe("wamid.ABC");

    const call = calls[0] as {
      input: string;
      init: { body: string; headers: Record<string, string> };
    };
    expect(call.input).toContain("/v23.0/phone-id/messages");
    expect(call.init.headers["Authorization"]).toBe("Bearer token");
    const body = JSON.parse(call.init.body) as Record<string, unknown>;
    expect(body["messaging_product"]).toBe("whatsapp");
    expect(body["type"]).toBe("template");
    expect(body["text"]).toBeUndefined();
  });

  it("reports Meta errors without throwing", async () => {
    const client = new WhatsAppCloudClient(resolveWhatsAppConfig(ENV).config!, errorFetch());
    const outcome = await client.sendTemplate("919876543210", {
      name: "payment_approved",
      language: { code: "en" },
      components: [],
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe("meta_132001");
    expect(outcome.error?.message).toBe("Template not found");
  });

  it("logs request resolution and the complete Meta error response without the token", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const client = new WhatsAppCloudClient(resolveWhatsAppConfig(ENV).config!, async () => ({
      ok: false,
      status: 400,
      headers: new Headers({ "x-fb-trace-id": "trace-123" }),
      json: async () => ({
        error: {
          message: "(#132001) Template name does not exist in the translation",
          code: 132001,
          error_data: { details: "template name (hello_world) does not exist in en_US" },
        },
      }),
    }));

    await client.sendTemplate(
      "919876543210",
      { name: "hello_world", language: { code: "en_US" }, components: [] },
      "registration.submitted",
    );

    const diagnosticText = JSON.stringify(info.mock.calls);
    expect(diagnosticText).toContain("registration.submitted");
    expect(diagnosticText).toContain("hello_world");
    expect(diagnosticText).toContain("trace-123");
    expect(diagnosticText).toContain("132001");
    expect(diagnosticText).toContain("does not exist in en_US");
    expect(diagnosticText).not.toContain("Bearer token");
    info.mockRestore();
  });

  it("reports a network failure as a provider error", async () => {
    const client = new WhatsAppCloudClient(resolveWhatsAppConfig(ENV).config!, async () => {
      throw new Error("socket closed");
    });
    const outcome = await client.sendTemplate("919876543210", {
      name: "payment_approved",
      language: { code: "en" },
      components: [],
    });
    expect(outcome.error?.code).toBe("network_error");
  });
});

function harness(fetchImpl: FetchLike) {
  const log = new InMemoryDeliveryLog();
  const service = createNotificationService({ log, deliveryEnabled: true });
  service.channels.register(new WhatsAppNotificationChannel({ env: ENV, fetchImpl }));
  return { log, service, options: { service } };
}

describe("provider registration and delivery updates", () => {
  it("records a sent delivery with the provider message id", async () => {
    const { impl } = okFetch("wamid.SENT");
    const { log, service, options } = harness(impl);

    expect(service.channels.has("whatsapp")).toBe(true);
    expect(service.channels.listAvailable().map((c) => c.id)).toContain("whatsapp");

    await publishRegistrationConfirmed(
      {
        organizationId: ORG,
        tournamentId: TOURNAMENT,
        registrationId: REGISTRATION,
        registrationNumber: "REG-000123",
        confirmedAt: "2026-08-05T08:00:00.000Z",
        fullName: "Anand V",
        phone: "+919876543210",
      },
      options,
    );

    const whatsapp = log.deliveries.filter((d) => d.channel === "whatsapp");
    expect(whatsapp).toHaveLength(1);
    expect(whatsapp[0]?.status).toBe("sent");
    expect(whatsapp[0]?.providerMessageId).toBe("wamid.SENT");
    expect(whatsapp[0]?.attempts).toBe(1);
  });

  it("records a failed delivery when Meta rejects the send", async () => {
    const { log, options } = harness(errorFetch());

    await publishRegistrationConfirmed(
      {
        organizationId: ORG,
        registrationId: REGISTRATION,
        registrationNumber: "REG-000123",
        confirmedAt: "2026-08-05T08:00:00.000Z",
        fullName: "Anand V",
        phone: "+919876543210",
      },
      options,
    );

    const whatsapp = log.deliveries.filter((d) => d.channel === "whatsapp");
    expect(whatsapp[0]?.status).toBe("failed");
    expect(whatsapp[0]?.error?.code).toBe("meta_132001");
    expect(whatsapp[0]?.attempts).toBe(1);
  });

  it("never fails the workflow when the provider throws", async () => {
    const { log, options } = harness(() => {
      throw new Error("boom");
    });

    const result = await publishRegistrationConfirmed(
      {
        organizationId: ORG,
        registrationId: REGISTRATION,
        registrationNumber: "REG-000123",
        confirmedAt: "2026-08-05T08:00:00.000Z",
        fullName: "Anand V",
        phone: "+919876543210",
      },
      options,
    );

    expect(result).not.toBeNull();
    const whatsapp = log.deliveries.filter((d) => d.channel === "whatsapp");
    expect(whatsapp[0]?.status).toBe("failed");
  });

  it("skips recipients with no WhatsApp number", async () => {
    const send = vi.fn();
    const { log, options } = harness(send as unknown as FetchLike);

    await publishRegistrationConfirmed(
      {
        organizationId: ORG,
        registrationId: REGISTRATION,
        registrationNumber: "REG-000123",
        confirmedAt: "2026-08-05T08:00:00.000Z",
        fullName: "Anand V",
      },
      options,
    );

    expect(send).not.toHaveBeenCalled();
    expect(log.deliveries.every((d) => d.channel !== "whatsapp")).toBe(true);
  });
});
