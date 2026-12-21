// The organizer bulk campaign rides the existing WhatsApp pipeline: same
// channel, same client, same delivery log. These tests pin the template
// contract (IMAGE header + {{1}}) and the reuse of the shared send path.

import { describe, expect, it, vi } from "vitest";

import { InMemoryDeliveryLog, createNotificationService } from "@/lib/notifications";
import {
  CAMPAIGN_BANNER_KEY,
  CAMPAIGN_MESSAGE_KEY,
  WHATSAPP_CAMPAIGN_EVENT,
  WhatsAppNotificationChannel,
  buildTemplateMessage,
  normalizeCampaignMessage,
  templateParametersFor,
} from "@/lib/notifications/whatsapp";
import type { NotificationEvent } from "@/lib/notifications/events";
import type { NotificationRecipient } from "@/lib/notifications/types";

const ORG = "11111111-1111-4111-8111-111111111111";
const BANNER = "https://example.supabase.co/storage/v1/object/public/event-banners/org/a.jpg";
const MESSAGE = "🏆 Castle & Coffee\nRegistrations are open!";
// Meta (#132018) rejects newlines in template parameters: {{1}} is single-line.
const MESSAGE_NORMALIZED = "🏆 Castle & Coffee Registrations are open!";

const recipient: NotificationRecipient = {
  id: "campaign:c1:919876543210",
  kind: "player",
  name: "919876543210",
  addresses: { whatsapp: "+91 98765 43210" },
};

const event = {
  id: "evt-1",
  name: WHATSAPP_CAMPAIGN_EVENT,
  scope: { organizationId: ORG },
  recipients: [recipient],
  payload: {
    [CAMPAIGN_MESSAGE_KEY]: MESSAGE,
    [CAMPAIGN_BANNER_KEY]: BANNER,
  },
  channels: ["whatsapp"],
  priority: "normal",
  occurredAt: new Date().toISOString(),
} as unknown as NotificationEvent;

describe("WhatsApp bulk campaign", () => {
  it("builds the approved template with an image header and the custom message as {{1}}", () => {
    const template = buildTemplateMessage(event, recipient, "en");
    expect(template?.name).toBe("chessmanager_custom_message_banner");
    const header = template?.components?.find((component) => component.type === "header");
    expect(header?.parameters?.[0]).toEqual({ type: "image", image: { link: BANNER } });
    const body = template?.components?.find((component) => component.type === "body");
    // The payload keeps the organizer's multi-line text, but the parameter
    // sent to Meta is normalized to a single line.
    expect(body?.parameters).toEqual([{ type: "text", text: MESSAGE_NORMALIZED }]);
  });

  it("never sends a body parameter containing characters Meta rejects", () => {
    const messy = "Line one\r\nLine two\tTabbed      spaced\n\n\nEnd";
    const [param] = templateParametersFor("chessmanager_custom_message_banner", {
      [CAMPAIGN_MESSAGE_KEY]: messy,
    });
    expect(param?.text).toBe("Line one Line two Tabbed spaced End");
    expect(param?.text).not.toMatch(/[\n\r\t]/);
    expect(param?.text).not.toMatch(/ {2,}/);
  });

  it("ignores WHATSAPP_TEMPLATE_OVERRIDE so the banner template is always used", () => {
    const template = buildTemplateMessage(event, recipient, "en", "some_other_template");
    expect(template?.name).toBe("chessmanager_custom_message_banner");
  });

  it("sends through the existing WhatsApp channel and records the delivery", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: "wamid.CAMPAIGN" }] }),
    }));
    const channel = new WhatsAppNotificationChannel({
      config: {
        appId: "a",
        appSecret: "b",
        wabaId: "w",
        phoneNumberId: "p",
        accessToken: "t",
        apiVersion: "v23.0",
        defaultLanguage: "en",
        baseUrl: "https://graph.facebook.com",
        templateOverride: null,
        v2TemplatesEnabled: false,
        approvedV2Templates: [],
        registrationConfirmedV2: false,
      },
      fetchImpl: fetchImpl as never,
    });

    const service = createNotificationService({
      log: new InMemoryDeliveryLog(),
      deliveryEnabled: true,
    });
    service.channels.register(channel);

    const result = await service.publish({
      name: WHATSAPP_CAMPAIGN_EVENT,
      scope: { organizationId: ORG },
      recipients: [recipient],
      channels: ["whatsapp"],
      payload: { [CAMPAIGN_MESSAGE_KEY]: MESSAGE, [CAMPAIGN_BANNER_KEY]: BANNER },
    });

    const delivery = result.deliveries.find((entry) => entry.channel === "whatsapp");
    expect(delivery?.status).toBe("sent");
    expect(delivery?.providerMessageId).toBe("wamid.CAMPAIGN");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("normalizeCampaignMessage (Meta #132018 guard)", () => {
  it("keeps a plain single-line message unchanged", () => {
    expect(normalizeCampaignMessage("Registrations are open!")).toBe("Registrations are open!");
  });

  it("collapses multiple line breaks into single spaces", () => {
    expect(
      normalizeCampaignMessage(
        "Hello!\n\nTournament registrations are open!\n\nRegister here:\nhttps://chessmanager.in/",
      ),
    ).toBe("Hello! Tournament registrations are open! Register here: https://chessmanager.in/");
  });

  it("handles Windows CRLF line breaks", () => {
    expect(normalizeCampaignMessage("First\r\nSecond\r\n\r\nThird")).toBe("First Second Third");
  });

  it("replaces tabs with a single space", () => {
    expect(normalizeCampaignMessage("Name:\tAnand\tV")).toBe("Name: Anand V");
  });

  it("collapses runs of consecutive spaces", () => {
    expect(normalizeCampaignMessage("Round 1     starts     soon")).toBe("Round 1 starts soon");
  });

  it("preserves URLs exactly", () => {
    expect(normalizeCampaignMessage("Register at https://chessmanager.in/t/abc-123?q=1 now")).toBe(
      "Register at https://chessmanager.in/t/abc-123?q=1 now",
    );
  });

  it("preserves emoji and punctuation", () => {
    expect(normalizeCampaignMessage("🏆 Castle & Coffee — don't miss it!\n♟️ Play!")).toBe(
      "🏆 Castle & Coffee — don't miss it! ♟️ Play!",
    );
  });

  it("keeps a long message intact (no truncation under the Meta limit)", () => {
    const long = `Announce\n${"x".repeat(900)}`;
    const result = normalizeCampaignMessage(long);
    expect(result).toBe(`Announce ${"x".repeat(900)}`);
    expect(result.length).toBeLessThanOrEqual(1024);
    expect(result).not.toMatch(/[\n\r\t]/);
  });

  it("normalizes an empty/whitespace-only message to an empty string", () => {
    expect(normalizeCampaignMessage("")).toBe("");
    expect(normalizeCampaignMessage(" \n\t\r\n ")).toBe("");
  });

  it("produces a Meta-safe parameter from the documented example", () => {
    const input =
      "🏆 Castle & Coffee Chess Tournament\n\nRegistrations are now open!\n\nRegister here:\nhttps://chessmanager.in/";
    const result = normalizeCampaignMessage(input);
    expect(result).toBe(
      "🏆 Castle & Coffee Chess Tournament Registrations are now open! Register here: https://chessmanager.in/",
    );
    expect(result).not.toMatch(/[\n\r\t]/);
    expect(result).not.toMatch(/ {5,}/);
  });
});
