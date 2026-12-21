// Phase 5.8 — organization channel settings as a server-side delivery gate.
//
// The organization-level toggles saved in public.notification_settings are the
// authoritative control over which channels may deliver. The gate lives in the
// dispatcher (the single delivery boundary every publisher funnels through), so
// no workflow, publisher, provider or template code changes.
//
// A disabled channel is never routed: its provider send() is never called and no
// channel delivery job is enqueued. Historical records are untouched, and
// re-enabling a channel only affects future events (nothing is replayed).

import type { NotificationChannelId } from "./types";
import type { NotificationRpcClient } from "./supabaseDeliveryLog";
import { createDefaultNotificationRpcClient } from "./defaultLog";

/** Which channels an organization allows. */
export type OrganizationChannelSettings = Readonly<Record<NotificationChannelId, boolean>>;

/** Table defaults in public.notification_settings, mirrored for fail-open. */
export const DEFAULT_CHANNEL_SETTINGS: OrganizationChannelSettings = Object.freeze({
  in_app: true,
  whatsapp: true,
  email: false,
  sms: false,
  push: false,
});

export function toChannelSettings(
  partial: Partial<Record<NotificationChannelId, boolean>> | null | undefined,
): OrganizationChannelSettings {
  return Object.freeze({ ...DEFAULT_CHANNEL_SETTINGS, ...(partial ?? {}) });
}

/** Resolves the saved channel settings for one organization. */
export interface ChannelSettingsProvider {
  resolve(organizationId: string): Promise<OrganizationChannelSettings>;
}

/** Fixed settings, per organization. Intended for tests and bootstrap code. */
export class StaticChannelSettingsProvider implements ChannelSettingsProvider {
  private readonly byOrganization = new Map<string, OrganizationChannelSettings>();
  private fallback: OrganizationChannelSettings;

  constructor(
    settings:
      | Partial<Record<NotificationChannelId, boolean>>
      | Record<string, Partial<Record<NotificationChannelId, boolean>>> = {},
    options: { perOrganization?: boolean } = {},
  ) {
    if (options.perOrganization) {
      for (const [organizationId, value] of Object.entries(settings)) {
        this.byOrganization.set(
          organizationId,
          toChannelSettings(value as Partial<Record<NotificationChannelId, boolean>>),
        );
      }
      this.fallback = DEFAULT_CHANNEL_SETTINGS;
    } else {
      this.fallback = toChannelSettings(
        settings as Partial<Record<NotificationChannelId, boolean>>,
      );
    }
  }

  set(organizationId: string, settings: Partial<Record<NotificationChannelId, boolean>>): this {
    this.byOrganization.set(organizationId, toChannelSettings(settings));
    return this;
  }

  async resolve(organizationId: string): Promise<OrganizationChannelSettings> {
    return this.byOrganization.get(organizationId) ?? this.fallback;
  }
}

/** Every channel enabled. Used where no gate is wanted (legacy/tests). */
export class AllowAllChannelSettingsProvider implements ChannelSettingsProvider {
  async resolve(): Promise<OrganizationChannelSettings> {
    return Object.freeze({ in_app: true, whatsapp: true, email: true, sms: true, push: true });
  }
}

interface SettingsRpcRow {
  in_app_enabled?: boolean | null;
  whatsapp_enabled?: boolean | null;
  email_enabled?: boolean | null;
}

export interface SupabaseChannelSettingsProviderOptions {
  client: NotificationRpcClient;
  /** Cache window; keeps a burst of recipients to one read. Default 15s. */
  ttlMs?: number;
  now?: () => number;
  onError?: (message: string) => void;
}

/**
 * Reads the saved settings through the SECURITY DEFINER RPC
 * notification_channel_settings, so the anonymous public-registration path is
 * gated with exactly the same authority as an organizer request.
 */
export class SupabaseChannelSettingsProvider implements ChannelSettingsProvider {
  private readonly client: NotificationRpcClient;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly onError: (message: string) => void;
  private readonly cache = new Map<string, { at: number; value: OrganizationChannelSettings }>();

  constructor(options: SupabaseChannelSettingsProviderOptions) {
    this.client = options.client;
    this.ttlMs = options.ttlMs ?? 15_000;
    this.now = options.now ?? (() => Date.now());
    this.onError =
      options.onError ??
      ((message) => console.warn(`[notifications] channel settings read failed: ${message}`));
  }

  async resolve(organizationId: string): Promise<OrganizationChannelSettings> {
    const cached = this.cache.get(organizationId);
    if (cached && this.now() - cached.at < this.ttlMs) return cached.value;

    let value = DEFAULT_CHANNEL_SETTINGS;
    try {
      const { data, error } = await this.client.rpc("notification_channel_settings", {
        _organization_id: organizationId,
      });
      if (error) {
        this.onError(error.message);
      } else {
        const row = (Array.isArray(data) ? data[0] : data) as SettingsRpcRow | null;
        value = toChannelSettings({
          in_app: row?.in_app_enabled ?? DEFAULT_CHANNEL_SETTINGS.in_app,
          whatsapp: row?.whatsapp_enabled ?? DEFAULT_CHANNEL_SETTINGS.whatsapp,
          email: row?.email_enabled ?? DEFAULT_CHANNEL_SETTINGS.email,
        });
      }
    } catch (error) {
      this.onError(error instanceof Error ? error.message : String(error));
    }

    this.cache.set(organizationId, { at: this.now(), value });
    return value;
  }

  /** Drops cached settings so a saved toggle takes effect immediately. */
  invalidate(organizationId?: string): void {
    if (organizationId) this.cache.delete(organizationId);
    else this.cache.clear();
  }
}

/** The provider used when nothing is injected; null when Supabase is absent. */
export function createDefaultChannelSettingsProvider(): ChannelSettingsProvider | null {
  const client = createDefaultNotificationRpcClient();
  return client ? new SupabaseChannelSettingsProvider({ client }) : null;
}
