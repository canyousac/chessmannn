// Phase 5.8 — organization channel settings are real, server-side delivery gates.
//
// Every case here goes through the ordinary NotificationService.publish() path
// used by the registration and payment workflows, so the gate is proven at the
// single delivery boundary rather than in UI or per-workflow code.

import { beforeEach, describe, expect, it } from "vitest";

import {
  InMemoryDeliveryLog,
  NotificationChannelRegistry,
  StaticChannelSettingsProvider,
  createNotificationService,
  publishPaymentApproved,
  publishRegistrationSubmitted,
  toChannelSettings,
  type ChannelSendResult,
  type NotificationChannel,
  type NotificationChannelId,
  type NotificationEvent,
  type NotificationRecipient,
} from "@/lib/notifications";

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "22222222-2222-4222-8222-222222222222";

class SpyChannel implements NotificationChannel {
  readonly available = true;
  readonly sent: Array<{ event: string; recipientId: string }> = [];

  constructor(
    readonly id: NotificationChannelId,
    readonly label = id,
  ) {}

  supports(): boolean {
    return true;
  }

  async send(
    event: NotificationEvent,
    recipient: NotificationRecipient,
  ): Promise<ChannelSendResult> {
    this.sent.push({ event: event.name, recipientId: recipient.id });
    return {
      channel: this.id,
      recipientId: recipient.id,
      status: "sent",
      providerMessageId: `${this.id}-${this.sent.length}`,
    };
  }
}

function harness(settings: Partial<Record<NotificationChannelId, boolean>>) {
  const inApp = new SpyChannel("in_app");
  const whatsapp = new SpyChannel("whatsapp");
  const email = new SpyChannel("email");
  const channels = new NotificationChannelRegistry();
  channels.register(inApp);
  channels.register(whatsapp);
  channels.register(email);
  const log = new InMemoryDeliveryLog();
  const gate = new StaticChannelSettingsProvider(settings);
  const service = createNotificationService({
    channels,
    log,
    channelSettings: gate,
    deliveryEnabled: true,
  });
  return { inApp, whatsapp, email, log, gate, service };
}

function publish(
  service: ReturnType<typeof harness>["service"],
  organizationId = ORG,
  channels: NotificationChannelId[] = ["in_app", "whatsapp", "email"],
) {
  return service.publish({
    name: "registration.submitted",
    scope: { organizationId },
    recipients: [{ id: "organizer-1", kind: "organizer" }],
    channels,
    payload: { registrationId: "reg-1" },
  });
}

describe("organization channel settings gate", () => {
  it("delivers on every channel that is on", async () => {
    const h = harness({ in_app: true, whatsapp: true, email: true });
    const result = await publish(h.service);

    expect(h.inApp.sent).toHaveLength(1);
    expect(h.whatsapp.sent).toHaveLength(1);
    expect(h.email.sent).toHaveLength(1);
    expect(result.deliveries.filter((d) => d.status === "sent")).toHaveLength(3);
  });

  it.each([
    ["in_app", { in_app: false, whatsapp: true, email: true }],
    ["whatsapp", { in_app: true, whatsapp: false, email: true }],
    ["email", { in_app: true, whatsapp: true, email: false }],
  ] as const)("never calls the provider of a disabled channel (%s off)", async (off, settings) => {
    const h = harness(settings);
    const result = await publish(h.service);

    const spies: Record<string, SpyChannel> = {
      in_app: h.inApp,
      whatsapp: h.whatsapp,
      email: h.email,
    };
    expect(spies[off]!.sent).toHaveLength(0);
    for (const [id, spy] of Object.entries(spies)) {
      if (id !== off) expect(spy.sent).toHaveLength(1);
    }

    const blocked = result.deliveries.find((d) => d.channel === off);
    expect(blocked?.status).toBe("skipped");
    expect(blocked?.error?.code).toBe("channel_disabled");
    expect(blocked?.attempts).toBe(0);
    expect(blocked?.providerMessageId).toBeNull();
  });

  it("channels are independent: turning one off leaves the others untouched", async () => {
    const h = harness({ in_app: true, whatsapp: false, email: false });
    await publish(h.service);
    expect(h.inApp.sent).toHaveLength(1);
    expect(h.whatsapp.sent).toHaveLength(0);
    expect(h.email.sent).toHaveLength(0);
  });

  it("sends nothing at all when every channel is off", async () => {
    const h = harness({ in_app: false, whatsapp: false, email: false });
    const result = await publish(h.service);

    expect(h.inApp.sent).toHaveLength(0);
    expect(h.whatsapp.sent).toHaveLength(0);
    expect(h.email.sent).toHaveLength(0);
    expect(result.deliveries.every((d) => d.status === "skipped")).toBe(true);
    expect(result.deliveries.every((d) => d.error?.code === "channel_disabled")).toBe(true);
  });

  it("keeps history and only affects future events when re-enabled", async () => {
    const h = harness({ in_app: true, whatsapp: true, email: false });
    await publish(h.service);
    const historyBefore = [...h.log.deliveries];
    expect(h.email.sent).toHaveLength(0);

    h.gate.set(ORG, { in_app: true, whatsapp: true, email: true });
    await publish(h.service);

    // nothing replayed: the first event's records are unchanged and the newly
    // enabled channel only delivered the second event.
    expect(h.log.deliveries.slice(0, historyBefore.length)).toEqual(historyBefore);
    expect(h.email.sent).toHaveLength(1);
    expect(h.email.sent[0]?.event).toBe("registration.submitted");
  });

  it("re-disabling stops delivery again", async () => {
    const h = harness({ whatsapp: true });
    await publish(h.service);
    h.gate.set(ORG, { whatsapp: false });
    await publish(h.service);
    expect(h.whatsapp.sent).toHaveLength(1);
  });

  it("is scoped per organization", async () => {
    const gate = new StaticChannelSettingsProvider(
      {
        [ORG]: { in_app: true, whatsapp: false },
        [OTHER_ORG]: { in_app: false, whatsapp: true },
      },
      { perOrganization: true },
    );
    const inApp = new SpyChannel("in_app");
    const whatsapp = new SpyChannel("whatsapp");
    const channels = new NotificationChannelRegistry();
    channels.register(inApp);
    channels.register(whatsapp);
    const service = createNotificationService({
      channels,
      log: new InMemoryDeliveryLog(),
      channelSettings: gate,
      deliveryEnabled: true,
    });

    await publish(service, ORG, ["in_app", "whatsapp"]);
    await publish(service, OTHER_ORG, ["in_app", "whatsapp"]);

    expect(inApp.sent).toHaveLength(1);
    expect(whatsapp.sent).toHaveLength(1);
  });

  it("cannot be bypassed by a caller requesting a disabled channel explicitly", async () => {
    const h = harness({ in_app: false, whatsapp: false, email: false });
    const result = await h.service.publish({
      name: "registration.submitted",
      scope: { organizationId: ORG },
      recipients: [{ id: "organizer-1", kind: "organizer" }],
      // a malicious client asking for every channel by hand
      channels: ["in_app", "whatsapp", "email", "sms", "push"],
      payload: {},
    });
    expect(result.deliveries.some((d) => d.status === "sent")).toBe(false);
    expect(h.inApp.sent).toHaveLength(0);
  });

  it("resolves the gate once per event, not per recipient", async () => {
    let reads = 0;
    const gate = {
      async resolve() {
        reads += 1;
        return toChannelSettings({ in_app: true });
      },
    };
    const inApp = new SpyChannel("in_app");
    const channels = new NotificationChannelRegistry();
    channels.register(inApp);
    const service = createNotificationService({
      channels,
      log: new InMemoryDeliveryLog(),
      channelSettings: gate,
      deliveryEnabled: true,
    });
    await service.publish({
      name: "registration.submitted",
      scope: { organizationId: ORG },
      recipients: [
        { id: "a", kind: "organizer" },
        { id: "b", kind: "organizer" },
        { id: "c", kind: "organizer" },
      ],
      channels: ["in_app"],
      payload: {},
    });
    expect(reads).toBe(1);
    expect(inApp.sent).toHaveLength(3);
  });

  it("defaults to the saved-table defaults when no settings row exists", async () => {
    const h = harness({});
    await publish(h.service);
    expect(h.inApp.sent).toHaveLength(1);
    expect(h.whatsapp.sent).toHaveLength(1);
    // email defaults to off in public.notification_settings
    expect(h.email.sent).toHaveLength(0);
  });
});

describe("existing workflows still publish through the gate", () => {
  let h: ReturnType<typeof harness>;

  beforeEach(() => {
    h = harness({ in_app: true, whatsapp: true, email: false });
  });

  it("registration.submitted reaches the enabled channels", async () => {
    const outcome = await publishRegistrationSubmitted(
      {
        organizationId: ORG,
        tournamentId: "t-1",
        registrationId: "reg-1",
        registrantName: "Ada",
        tournamentName: "Open",
      },
      { service: h.service },
    );
    expect(outcome?.duplicate).toBe(false);
    expect(h.inApp.sent).toHaveLength(1);
    expect(h.whatsapp.sent.length + h.inApp.sent.length).toBeGreaterThan(0);
  });

  it("payment.approved is blocked when whatsapp is off but in-app still runs", async () => {
    h.gate.set(ORG, { in_app: true, whatsapp: false });
    await publishPaymentApproved(
      {
        organizationId: ORG,
        tournamentId: "t-1",
        registrationId: "reg-1",
        registrantName: "Ada",
        tournamentName: "Open",
      },
      { service: h.service },
    );
    expect(h.whatsapp.sent).toHaveLength(0);
    expect(h.inApp.sent).toHaveLength(1);
  });
});
