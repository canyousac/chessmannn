// Phase 5.5 — in-app notification channel behaviour.

import { describe, expect, it } from "vitest";

import { InAppNotificationChannel } from "@/lib/notifications/inApp/channel";
import { resolveInAppContent } from "@/lib/notifications/inApp/presentation";
import { createNotificationService } from "@/lib/notifications/container";
import type { NotificationRpcClient } from "@/lib/notifications/supabaseDeliveryLog";

function stubClient(calls: { fn: string; params: Record<string, unknown> }[], data: unknown = 2) {
  const client: NotificationRpcClient = {
    rpc(fn, params) {
      calls.push({ fn, params });
      return Promise.resolve({ data, error: null });
    },
  };
  return client;
}

const input = {
  name: "registration.submitted" as const,
  scope: { organizationId: "org-1", tournamentId: "tour-1" },
  recipients: [{ id: "player-1", kind: "player" as const }],
  payload: {
    player_name: "Ada Lovelace",
    tournament_name: "Spring Open",
    registration_number: "R-014",
  },
  idempotencyKey: "registration.submitted:reg-1",
};

describe("in-app notification channel", () => {
  it("writes one publish RPC carrying resolved content and a deep-link target", async () => {
    const calls: { fn: string; params: Record<string, unknown> }[] = [];
    const channel = new InAppNotificationChannel({ client: stubClient(calls) });
    const service = createNotificationService({ deliveryEnabled: true });
    service.channels.register(channel);

    const result = await service.publish(input);

    expect(result.deliveries.some((d) => d.channel === "in_app" && d.status === "sent")).toBe(true);
    const publish = calls.find((c) => c.fn === "app_notification_publish");
    expect(publish).toBeDefined();
    expect(publish?.params["_organization_id"]).toBe("org-1");
    expect(publish?.params["_priority"]).toBe("high");
    expect(publish?.params["_deep_link_tab"]).toBe("inbox");
    expect(publish?.params["_deep_link_ref"]).toBe("R-014");
    expect(publish?.params["_dedupe_key"]).toBe("registration.submitted:reg-1");
  });

  it("is unavailable without a client and never throws on provider errors", async () => {
    expect(new InAppNotificationChannel({ client: null }).available).toBe(false);

    const failing: NotificationRpcClient = {
      rpc: () => Promise.resolve({ data: null, error: { message: "boom" } }),
    };
    const channel = new InAppNotificationChannel({ client: failing });
    const event = createNotificationService().buildEvent(input);
    const outcome = await channel.send(event, input.recipients[0]!);
    expect(outcome.status).toBe("failed");
  });

  it("maps every wired event to content and skips unmapped ones", () => {
    const service = createNotificationService();
    for (const name of [
      "registration.submitted",
      "registration.confirmed",
      "payment.approved",
      "payment.rejected",
    ] as const) {
      const event = service.buildEvent({ ...input, name });
      expect(resolveInAppContent(event)?.title.length).toBeGreaterThan(0);
    }
    const unmapped = service.buildEvent({ ...input, name: "results.published" });
    expect(resolveInAppContent(unmapped)).toBeNull();
  });
});

// Regression: WhatsApp V2 mode must not affect in-app notifications.
describe("registration.submitted in-app content is unchanged", () => {
  it("still resolves in-app content for registration.submitted", () => {
    const content = resolveInAppContent({
      name: "registration.submitted",
      scope: { organizationId: "org" },
      recipients: [],
      payload: { full_name: "Anjali R", tournament_name: "Summer Rapid Open 2026" },
    } as never);
    expect(content).not.toBeNull();
    expect(content!.title.length).toBeGreaterThan(0);
  });
});
