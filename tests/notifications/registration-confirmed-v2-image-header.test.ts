// registration_confirmed_v1: IMAGE header media comes from the event's own
// Social preview image (Events → Branding → Social preview image). The image is
// NOT a body variable; body variables stay {{1}}..{{6}} and the dynamic
// "View Registration" URL button is preserved.

import { describe, expect, it, vi } from "vitest";

import {
  InMemoryDeliveryLog,
  createNotificationService,
  publishRegistrationConfirmed,
} from "@/lib/notifications";
import { WhatsAppNotificationChannel } from "@/lib/notifications/whatsapp/channel";
import { resolvePublicMediaUrl } from "@/lib/notifications/whatsapp/media";
import {
  buildTemplateMessage,
  resolveTemplateForEvent,
  templateHeaderImageKey,
  templateParameterKeys,
  templateUrlButtonKey,
} from "@/lib/notifications/whatsapp/templates";
import { parseBranding } from "@/lib/events/registration-branding";

const SOCIAL_IMAGE =
  "https://project.supabase.co/storage/v1/object/public/event-banners/org-1/social-a.jpg";
const OTHER_SOCIAL_IMAGE =
  "https://project.supabase.co/storage/v1/object/public/event-banners/org-1/social-b.png";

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
  eventDate: "Sun 23 Aug 2026",
  eventTime: "10:00 AM",
  venue: "Community Hall, Chennai",
  socialPreviewImageUrl: SOCIAL_IMAGE,
};

const recipient = {
  id: context.registrationId,
  kind: "player" as const,
  name: context.fullName,
  addresses: { whatsapp: context.phone },
};

async function publishedPayload(
  overrides: Partial<typeof context> = {},
): Promise<Record<string, unknown>> {
  const log = new InMemoryDeliveryLog();
  await publishRegistrationConfirmed(
    { ...context, ...overrides },
    { service: createNotificationService({ log }) },
  );
  return log.events[0]!.payload as Record<string, unknown>;
}

function messageFrom(payload: Record<string, unknown>) {
  return buildTemplateMessage(
    {
      name: "registration.confirmed",
      scope: { organizationId: context.organizationId },
      recipients: [recipient],
      payload,
    } as never,
    recipient,
    "en_US",
    null,
    { registrationConfirmedV2: true },
  );
}

describe("registration_confirmed_v1 template shape", () => {
  it("declares the six body variables in order", () => {
    expect(templateParameterKeys("registration_confirmed_v1")).toEqual([
      "full_name",
      "tournament_name",
      "registration_number",
      "event_date",
      "event_time",
      "venue",
    ]);
  });

  it("takes its header media from the event social preview image key", () => {
    expect(templateHeaderImageKey("registration_confirmed_v1")).toBe("event_social_image_url");
    expect(templateUrlButtonKey("registration_confirmed_v1")).toBe("tracking_url");
  });

  it("is selected for registration.confirmed only when enabled", () => {
    expect(resolveTemplateForEvent("registration.confirmed", null)!.name).toBe(
      "registration_confirmed",
    );
    expect(
      resolveTemplateForEvent("registration.confirmed", null, { registrationConfirmedV2: true })!
        .name,
    ).toBe("registration_confirmed_v1");
  });
});

describe("registration confirmation → event social preview image", () => {
  it("resolves the event branding social image and nothing else", () => {
    const branding = parseBranding({
      hero: { desktop: "https://cdn.example/banner.jpg" },
      gallery: ["https://cdn.example/gallery-1.jpg"],
      social: { image: SOCIAL_IMAGE },
    });
    expect(branding.social.image).toBe(SOCIAL_IMAGE);
    expect(branding.social.image).not.toBe(branding.hero.desktop);
  });

  it("carries the image and schedule through the publisher payload", async () => {
    const payload = await publishedPayload();
    expect(payload["event_social_image_url"]).toBe(SOCIAL_IMAGE);
    expect(payload["event_date"]).toBe("Sun 23 Aug 2026");
    expect(payload["event_time"]).toBe("10:00 AM");
    expect(payload["venue"]).toBe("Community Hall, Chennai");
  });

  it("sends header image, six ordered body params and the URL button", async () => {
    const message = messageFrom(await publishedPayload());
    expect(message!.name).toBe("registration_confirmed_v1");

    const header = message!.components.find((c) => c.type === "header");
    expect(header).toBeDefined();
    expect(header!.parameters[0]).toEqual({ type: "image", image: { link: SOCIAL_IMAGE } });

    const body = message!.components.find((c) => c.type === "body");
    expect(body!.parameters.map((p) => (p as { text: string }).text)).toEqual([
      "Anjali R",
      "Summer Rapid Open 2026",
      "SRO-0042",
      "Sun 23 Aug 2026",
      "10:00 AM",
      "Community Hall, Chennai",
    ]);

    const button = message!.components.find((c) => c.type === "button");
    expect(button).toMatchObject({ sub_type: "url", index: "0" });
    expect((button as { parameters: { text: string }[] }).parameters[0]!.text).toBe(
      "tok_abcdefghijklmnop",
    );
  });

  it("sends each event its own social preview image", async () => {
    const first = messageFrom(await publishedPayload());
    const second = messageFrom(
      await publishedPayload({ socialPreviewImageUrl: OTHER_SOCIAL_IMAGE }),
    );
    const link = (message: typeof first) =>
      (
        message!.components.find((c) => c.type === "header") as {
          parameters: { image: { link: string } }[];
        }
      ).parameters[0]!.image.link;
    expect(link(first)).toBe(SOCIAL_IMAGE);
    expect(link(second)).toBe(OTHER_SOCIAL_IMAGE);
  });

  it("reaches the Meta Cloud API with the header image link", async () => {
    const calls: string[] = [];
    const channel = new WhatsAppNotificationChannel({
      config: {
        appId: "a",
        appSecret: "b",
        wabaId: "c",
        phoneNumberId: "d",
        accessToken: "e",
        apiVersion: "v23.0",
        defaultLanguage: "en_US",
        baseUrl: "https://graph.test",
        templateOverride: null,
        registrationConfirmedV2: true,
      },
      fetchImpl: async (_url, init) => {
        calls.push(init.body);
        return { ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.1" }] }) };
      },
    });

    const result = await channel.send(
      {
        name: "registration.confirmed",
        scope: { organizationId: context.organizationId },
        recipients: [recipient],
        payload: await publishedPayload(),
      } as never,
      recipient,
    );

    expect(result.status).toBe("sent");
    const sent = JSON.parse(calls[0]!) as {
      template: { name: string; components: { type: string; parameters: unknown[] }[] };
    };
    expect(sent.template.name).toBe("registration_confirmed_v1");
    expect(sent.template.components[0]).toEqual({
      type: "header",
      parameters: [{ type: "image", image: { link: SOCIAL_IMAGE } }],
    });
  });
});

describe("missing or unusable social preview image", () => {
  it("rejects signed/private storage URLs and blanks", () => {
    expect(resolvePublicMediaUrl(null).reason).toBe("missing");
    expect(resolvePublicMediaUrl("/local/banner.jpg").reason).toBe("not_absolute");
    expect(
      resolvePublicMediaUrl(
        "https://project.supabase.co/storage/v1/object/sign/event-banners/x.jpg?token=abc",
      ).reason,
    ).toBe("not_public");
    expect(resolvePublicMediaUrl(SOCIAL_IMAGE).url).toBe(SOCIAL_IMAGE);
  });

  it("logs a diagnostic and falls back to the header-less template", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const message = messageFrom(await publishedPayload({ socialPreviewImageUrl: null }));

    expect(spy).toHaveBeenCalled();
    expect(JSON.stringify(spy.mock.calls[0])).toContain("registration_confirmed_v1");
    spy.mockRestore();

    expect(message!.name).toBe("registration_confirmed");
    expect(message!.components.every((c) => c.type !== "header")).toBe(true);
    expect(message!.components).toHaveLength(1);
  });
});

describe("V1 behaviour is untouched", () => {
  it("keeps the four-variable body-only registration_confirmed message", async () => {
    const message = buildTemplateMessage(
      {
        name: "registration.confirmed",
        scope: { organizationId: context.organizationId },
        recipients: [recipient],
        payload: await publishedPayload(),
      } as never,
      recipient,
      "en_US",
    );
    expect(message!.name).toBe("registration_confirmed");
    expect(message!.components).toHaveLength(1);
    expect(message!.components[0]!.type).toBe("body");
    expect(message!.components[0]!.parameters).toHaveLength(4);
  });

  it("leaves payment templates header-less", () => {
    expect(templateHeaderImageKey("payment_approved")).toBeNull();
    expect(templateHeaderImageKey("payment_rejected")).toBeNull();
    expect(templateHeaderImageKey("registration_confirmed")).toBeNull();
  });
});
