// Meta template `registration_confirmed` is approved with exactly 4 body
// variables. Sending any other count fails with (#132000).

import { describe, expect, it } from "vitest";

import {
  InMemoryDeliveryLog,
  createNotificationService,
  publishRegistrationConfirmed,
} from "@/lib/notifications";
import {
  buildTemplateMessage,
  templateNameForEvent,
  templateParameterKeys,
  templateParametersFor,
} from "@/lib/notifications/whatsapp/templates";

const context = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  organizationName: "Vishal Chess Academy",
  tournamentId: "22222222-2222-4222-8222-222222222222",
  tournamentName: "Summer Rapid Open 2026",
  registrationId: "33333333-3333-4333-8333-333333333333",
  registrationNumber: "SRO-0042",
  fullName: "Anjali R",
  email: "anjali@example.com",
  phone: "+919876543210",
  trackingUrl: "https://blitzzing.example/status/tok_abcdefghijklmnop",
  confirmedAt: "2026-08-06T11:00:00.000Z",
};

describe("registration.confirmed WhatsApp mapping", () => {
  it("maps to the registration_confirmed template", () => {
    expect(templateNameForEvent("registration.confirmed")).toBe("registration_confirmed");
  });

  it("declares exactly the four approved parameters in order", () => {
    expect(templateParameterKeys("registration_confirmed")).toEqual([
      "full_name",
      "tournament_name",
      "registration_number",
      "tracking_url",
    ]);
  });

  it("sends exactly 4 body parameters, in order, from a real publish", async () => {
    const log = new InMemoryDeliveryLog();
    await publishRegistrationConfirmed(context, {
      service: createNotificationService({ log }),
    });

    const event = log.events[0]!;
    const payload = event.payload as Record<string, unknown>;

    const parameters = templateParametersFor("registration_confirmed", payload);
    expect(parameters).toHaveLength(4);
    expect(parameters.map((p) => p.text)).toEqual([
      "Anjali R",
      "Summer Rapid Open 2026",
      "SRO-0042",
      context.trackingUrl,
    ]);
    for (const parameter of parameters) {
      expect(parameter.type).toBe("text");
      expect(parameter.text).not.toBe("-");
    }
  });

  it("builds a single body component with no header and no extra params", async () => {
    const log = new InMemoryDeliveryLog();
    await publishRegistrationConfirmed(context, {
      service: createNotificationService({ log }),
    });
    const logged = log.events[0]!;
    const recipient = {
      id: context.registrationId,
      kind: "player" as const,
      name: context.fullName,
      phone: context.phone,
    };

    const message = buildTemplateMessage(
      {
        name: "registration.confirmed",
        scope: { organizationId: context.organizationId },
        recipients: [recipient],
        payload: logged.payload as Record<string, unknown>,
      } as never,
      recipient,
      "en_US",
    );
    expect(message).not.toBeNull();
    expect(message!.name).toBe("registration_confirmed");
    expect(message!.components).toHaveLength(1);
    expect(message!.components[0]!.type).toBe("body");
    expect(message!.components[0]!.parameters).toHaveLength(4);
  });
});
