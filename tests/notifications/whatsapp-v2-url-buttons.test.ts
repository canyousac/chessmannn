// Regression: V2 dynamic URL buttons must send ONLY the replacement value.
// Meta's template holds the placeholder (.../status/{{1}}) and substitutes the
// API button parameter for it. A parameter that still contains "{{1}}" arrives
// as /status/%7B%7B1%7D%7D<token> in the player's WhatsApp message.

import { describe, expect, it } from "vitest";

import { buildTemplateMessage, urlButtonSuffix } from "@/lib/notifications/whatsapp/templates";

const HOST = "https://vishalchessacademy.chessmanager.in";
const PUBLIC_TOKEN = "5fc10906d316480a8f38db3d38bc9489";
const FORM_TOKEN = "def95da7cd3c4fce881db5986db4ed26";
const SOCIAL_IMAGE =
  "https://project.supabase.co/storage/v1/object/public/event-banners/org-1/social.jpg";

const recipient = {
  id: "33333333-3333-4333-8333-333333333333",
  kind: "player" as const,
  name: "Anjali R",
  addresses: { whatsapp: "+919876543210" },
};

const V2 = { v2TemplatesEnabled: true };

function messageFor(eventName: string, payload: Record<string, unknown>) {
  return buildTemplateMessage(
    {
      name: eventName,
      scope: { organizationId: "11111111-1111-4111-8111-111111111111" },
      recipients: [recipient],
      payload,
    } as never,
    recipient,
    "en",
    null,
    V2 as never,
  );
}

function buttonParameter(message: ReturnType<typeof buildTemplateMessage>): string {
  const button = message!.components.find((component) => component.type === "button");
  expect(button).toMatchObject({ sub_type: "url", index: "0" });
  return (button as { parameters: { type: string; text: string }[] }).parameters[0]!.text;
}

const basePayload = {
  full_name: "Anjali R",
  tournament_name: "Summer Rapid Open 2026",
  registration_number: "SRO-0042",
  event_date: "Sun 23 Aug 2026",
  event_time: "10:00 AM",
  venue: "Community Hall, Chennai",
  payment_amount: "500",
  event_social_image_url: SOCIAL_IMAGE,
};

describe("V2 dynamic URL button parameters", () => {
  function expectBareToken(parameter: string, expected: string) {
    expect(parameter).toBe(expected);
    expect(parameter).not.toContain("{{1}}");
    expect(parameter).not.toContain("%7B%7B1%7D%7D");
    expect(parameter).not.toContain("https://");
    expect(parameter).not.toContain("?r=");
    expect(parameter).not.toContain("&step=");
  }

  it("registration_confirmed_v1 sends only the public token", () => {
    const message = messageFor("registration.confirmed", {
      ...basePayload,
      tracking_url: `${HOST}/status/${PUBLIC_TOKEN}`,
    });
    expect(message!.name).toBe("registration_confirmed_v1");
    const parameter = buttonParameter(message);
    expectBareToken(parameter, PUBLIC_TOKEN);
    expect(`${HOST}/status/${parameter}`).toBe(`${HOST}/status/${PUBLIC_TOKEN}`);
  });

  it("payment_rejected_v2 sends only the public token", () => {
    const message = messageFor("payment.rejected", {
      ...basePayload,
      decision_kind: "rejected",
      rejection_reason: "Screenshot shows a different amount.",
      tracking_url: `${HOST}/status/${PUBLIC_TOKEN}`,
    });
    expect(message!.name).toBe("payment_rejected_v2");
    const parameter = buttonParameter(message);
    expectBareToken(parameter, PUBLIC_TOKEN);
    expect(`${HOST}/status/${parameter}`).toBe(`${HOST}/status/${PUBLIC_TOKEN}`);
  });

  it("payment_reupload_requested_v2 sends only the registration form token", () => {
    const message = messageFor("payment.rejected", {
      ...basePayload,
      decision_kind: "reupload",
      reupload_reason: "The screenshot is blurred.",
      tracking_url: `${HOST}/register/${FORM_TOKEN}?r=${PUBLIC_TOKEN}&step=payment`,
    });
    expect(message!.name).toBe("payment_reupload_requested_v2");
    const parameter = buttonParameter(message);
    expectBareToken(parameter, FORM_TOKEN);
    expect(`${HOST}/register/${parameter}`).toBe(`${HOST}/register/${FORM_TOKEN}`);
  });

  it("strips a leaked placeholder, raw or percent-encoded", () => {
    expect(urlButtonSuffix(`${HOST}/status/{{1}}${PUBLIC_TOKEN}`)).toBe(PUBLIC_TOKEN);
    expect(urlButtonSuffix(`${HOST}/status/%7B%7B1%7D%7D${PUBLIC_TOKEN}`)).toBe(PUBLIC_TOKEN);
    expect(urlButtonSuffix(`{{1}}${PUBLIC_TOKEN}`)).toBe(PUBLIC_TOKEN);
    expect(urlButtonSuffix("{{1}}")).toBeNull();
    expect(urlButtonSuffix(`${HOST}/register/${FORM_TOKEN}?r=${PUBLIC_TOKEN}&step=payment`)).toBe(
      FORM_TOKEN,
    );
  });

  it("never emits a placeholder or a full URL in any V2 button parameter", () => {
    const parameters = [
      buttonParameter(
        messageFor("registration.confirmed", {
          ...basePayload,
          tracking_url: `${HOST}/status/{{1}}${PUBLIC_TOKEN}`,
        }),
      ),
      buttonParameter(
        messageFor("payment.rejected", {
          ...basePayload,
          decision_kind: "rejected",
          rejection_reason: "no",
          tracking_url: `${HOST}/status/{{1}}${PUBLIC_TOKEN}`,
        }),
      ),
      buttonParameter(
        messageFor("payment.rejected", {
          ...basePayload,
          decision_kind: "reupload",
          reupload_reason: "blurred",
          tracking_url: `${HOST}/register/{{1}}${FORM_TOKEN}?r=${PUBLIC_TOKEN}&step=payment`,
        }),
      ),
    ];
    for (const parameter of parameters) {
      expect(parameter).not.toContain("{{1}}");
      expect(parameter).not.toContain("%7B%7B1%7D%7D");
      expect(parameter).not.toContain("https://");
      expect(parameter).not.toContain("?r=");
      expect(parameter).not.toContain("&step=");
      expect(encodeURIComponent(parameter)).not.toContain("%7B%7B1%7D%7D");
    }
  });
});
